// ============================================================
// 花紋インサイト：事務所サイト（kamon-law.com）の「お知らせ」の欄（2026-12-12）
// ・下書きはクラウド（月1本）か Mac の Claude が作り、道具（仕組み/prepare_oshirase.py）が
//   GitHub の非公開の保管場所（kamon-insight）の お知らせ/公開用/<No>.json と お知らせの状態.json に置く
// ・先生がここで押せるのは「承認して予約」「直してほしい」「予約を取り消す」だけ。インサイトの記事の帳面（記事の状態.json）には触れない
// ・承認すると、WordPress の標準の投稿（/wp/v2/posts）に、分類（ニュース 21／セミナー 22）を付けて予約公開する。画像は付けない
// ・公開の時刻は公開予定のとおり。過ぎていたら、承認の次の10:00（日本時間）。すぐには出さない
// ・名前はすべて news / NEWS で始める（index.html の名前とぶつかると、アプリ全体が動かなくなるため）
// ============================================================
'use strict';
const NEWS_STATE = 'お知らせの状態.json';
const NEWS_DIR = 'お知らせ/公開用/';
const NEWS_NO = /^\d+$/;
const NEWS_STATUS = { '確認待ち': 'st-wait', '修正依頼': 'st-wait', '公開予定': 'st-ok', '公開済み': 'st-ok' };
const NEWS_MARGIN = 5 * 60 * 1000; // これより近い公開予定は、次の10:00に回す（予約の手前で公開の時刻を過ぎないため）
const NEWS_HOUR_UTC = 1;           // 10:00（日本時間）＝ 1:00（GMT）
const NEWS_WD = '日月火水木金土';
const NEWS_CATS = [21, 22];       // ニュース・セミナー（仕組み/prepare_oshirase.py の CATS と同じ番号）

const newsEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const newsObj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const newsTime = (e) => { const t = Date.parse(newsObj(e)['公開予定']); return Number.isNaN(t) ? 0 : t; };

// 一覧：確認待ち・修正依頼・公開予定は公開予定の早い順、公開済みは新しい5件
function newsLists(state) {
  const all = newsObj(state);
  const pick = (s) => Object.keys(all).filter((no) => newsObj(all[no])['状態'] === s).sort((a, b) => newsTime(all[a]) - newsTime(all[b]));
  return { machi: pick('確認待ち'), shusei: pick('修正依頼'), yotei: pick('公開予定'), sumi: pick('公開済み').reverse().slice(0, 5) };
}

// ミリ秒 → 日本時間の「YYYY-MM-DDTHH:MM:SS+09:00」
function newsIsoJST(ms) {
  return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 19) + '+09:00';
}

// 公開の時刻：公開予定が今より5分以上先ならその時刻。そうでなければ、今から5分以上先の次の10:00（日本時間）
function newsWhen(iso, nowMs) {
  let t = Date.parse(iso);
  const limit = nowMs + NEWS_MARGIN;
  if (Number.isNaN(t) || t <= limit) {
    const j = new Date(limit + 9 * 3600 * 1000); // 日本時間の日付をとるため
    t = Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate(), NEWS_HOUR_UTC, 0, 0);
    if (t <= limit) t += 24 * 3600 * 1000;
  }
  return { gmt: new Date(t).toISOString().slice(0, 19), iso: newsIsoJST(t) };
}

// 「1月1日（金）10:00」（端末の時間帯によらず日本時間で）
function newsJpWhen(iso) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const j = new Date(t + 9 * 3600 * 1000);
  return `${j.getUTCMonth() + 1}月${j.getUTCDate()}日（${NEWS_WD[j.getUTCDay()]}）${j.getUTCHours()}:${String(j.getUTCMinutes()).padStart(2, '0')}`;
}

// WordPress に入れる中身：wp_id があれば同じ投稿を直す（2本目を作らない）
function newsPostBody(d, e, nowMs) {
  const w = newsWhen(d['公開予定'], nowMs);
  const id = newsObj(e).wp_id;
  return {
    path: id ? `/wp/v2/posts/${id}` : '/wp/v2/posts',
    json: { status: 'future', date_gmt: w.gmt, title: d['タイトル'], content: d['本文'], slug: d['スラッグ'], categories: [d['分類ID']] },
  };
}

function newsCard(no, e) {
  const x = newsObj(e);
  return `<a class="card" href="#/n/${newsEsc(no)}">
    <div class="chips"><span class="chip">お知らせ</span><span class="chip ${NEWS_STATUS[x['状態']] || ''}">${newsEsc(x['状態'] || '')}</span><span class="muted">${newsEsc(newsJpWhen(x['公開予定']))}</span></div>
    <h3>${newsEsc(x['タイトル'] || ('お知らせNo ' + no))}</h3></a>`;
}

// ---------- GitHub（index.html の gh の道具を使う） ----------
async function newsLoad() {
  return newsObj(await ghGetRawJSON(NEWS_STATE));
}

// お知らせの状態を書きかえる（クラウドと同時に書いてもぶつからないよう、読み直してから自分の分だけ変える）
async function newsUpdate(changes, message) {
  for (let i = 0; i < 4; i++) {
    const { data, sha } = await ghGetJSON(NEWS_STATE);
    const st = newsObj(data);
    for (const [no, patch] of Object.entries(changes)) st[no] = { ...newsObj(st[no]), ...patch };
    try { await ghPutJSON(NEWS_STATE, st, sha, message); return st; }
    catch (e) { if (e.message !== 'CONFLICT') throw e; await new Promise((r) => setTimeout(r, 800)); }
  }
  throw new Error('保存がぶつかりました。もう一度押してください');
}

// 公開予定の時刻を過ぎたものを、事務所サイトで公開されたか確かめて「公開済み」にする
async function newsAfterPublish(st) {
  const changes = {};
  for (const no of newsLists(st).yotei) {
    const e = st[no];
    if (!e.wp_id || newsTime(e) > Date.now()) continue;
    try {
      const p = await wp(`/wp/v2/posts/${e.wp_id}?context=edit&_fields=status,link`);
      if (p.status === 'publish') changes[no] = { '状態': '公開済み', URL: p.link };
    } catch (_) {}
  }
  if (!Object.keys(changes).length) return st;
  try { return await newsUpdate(changes, 'アプリ：お知らせの公開済みの記録'); } catch (_) { return st; }
}

// ---------- 画面 ----------
function newsSections(st) {
  const L = newsLists(st);
  const part = (title, nos) => (nos.length ? `<div class="section-title">${title}</div>` + nos.map((no) => newsCard(no, st[no])).join('') : '');
  return part(`お知らせの確認をお願いします（${L.machi.length}本）`, L.machi)
    + part('お知らせ：Claudeが修正中（次の夕方に届きます）', L.shusei)
    + part('お知らせ：公開予定', L.yotei)
    + part('最近のお知らせ', L.sumi);
}

async function newsHome() {
  const box = document.getElementById('newsbox');
  if (!box) return;
  let st;
  try { st = await newsLoad(); }
  catch (_) { box.innerHTML = '<div class="muted" style="margin:8px 2px">お知らせを読み込めませんでした。</div>'; return; }
  box.innerHTML = newsSections(st);
  const st2 = await newsAfterPublish(st);
  if (st2 !== st) { const b = document.getElementById('newsbox'); if (b) b.innerHTML = newsSections(st2); }
}

function newsText(s) {
  return typeof renderMd === 'function' ? renderMd(String(s || '')) : newsEsc(s).replace(/\n/g, '<br>');
}

async function newsRenderItem(raw) {
  hideActions();
  const no = decodeURIComponent(String(raw || ''));
  const back = '<a class="back" href="#/">‹ 一覧へ</a>';
  if (!NEWS_NO.test(no)) { $view.innerHTML = back + '<div class="banner err">お知らせが見つかりません。</div>'; return; }
  $view.innerHTML = '<div class="loading">読み込み中…</div>';
  let d, st;
  try { st = await newsLoad(); d = await ghGetRawJSON(`${NEWS_DIR}${no}.json`); if (!d) throw new Error('お知らせが見つかりません'); }
  catch (err) { $view.innerHTML = `${back}<div class="banner err">読み込めませんでした（${newsEsc(err.message)}）。</div>`; return; }
  const e = newsObj(st[no]);
  const s = e['状態'];
  let head = `${back}
    <div class="chips" style="margin-bottom:6px"><span class="chip">お知らせ・${newsEsc(d['分類'])}</span><span class="chip ${NEWS_STATUS[s] || ''}">${newsEsc(s || '')}</span></div>
    <p class="muted" style="margin:0 0 10px">公開予定：${newsEsc(newsJpWhen(s === '公開予定' || s === '公開済み' ? e['公開予定'] : d['公開予定']))}／${newsEsc(d['文字数'])}字</p>`;
  if (s === '修正依頼') head += `<div class="banner warn"><b>修正をお願い済みです</b>（次のクラウドの作業（夕方）で直して、もう一度届きます）<div class="note">${newsEsc(e['修正依頼'] || '')}</div></div>`;
  if (s === '公開予定' || s === '公開済み') head += `<div class="banner ok">${s === '公開予定' ? newsEsc(newsJpWhen(e['公開予定'])) + 'に公開されます。' : '公開済みです。'} ${e.URL ? `<a href="${newsEsc(e.URL)}" target="_blank" rel="noopener">事務所サイトで見る</a>` : ''}</div>`;
  if (Array.isArray(d['注意']) && d['注意'].length) head += `<div class="banner warn">${d['注意'].map(newsEsc).join('<br>')}</div>`;
  $view.innerHTML = head + `<article class="post"><h1>${newsEsc(d['タイトル'])}</h1>${d['確認用HTML'] || ''}</article>
    <details class="card" style="margin-top:12px"><summary>話題を選んだ理由</summary><div class="md">${newsText(d['話題を選んだ理由'])}</div></details>
    <details class="card"><summary>確かめた事実</summary><div class="md">${newsText(d['確かめた事実'])}</div></details>
    <details class="card"><summary>広告ルールの確認</summary><div class="md">${newsText(d['広告ルールの確認'])}</div></details>
    <div id="fixbox"></div>`;
  if (s === '確認待ち') {
    $actions.innerHTML = `<div class="row"><button class="btn sub" id="fix">直してほしい</button><button class="btn ok" id="ok">承認して予約</button></div>`;
    $actions.hidden = false;
    document.getElementById('ok').onclick = () => newsApprove(no, d);
    document.getElementById('fix').onclick = () => newsOpenFix(no);
  } else if (s === '公開予定' && e.wp_id) {
    $actions.innerHTML = `<div class="row"><button class="btn sub" id="cancel" style="flex:1">予約を取り消す（下書きに戻す）</button></div>`;
    $actions.hidden = false;
    document.getElementById('cancel').onclick = () => newsCancel(no, e);
  }
}

let newsApproving = false; // 「承認して予約」を続けて押しても、1回だけ動かす（2本目の投稿を作らない）

// 押せるボタンを止める・戻す（node のテストでは $actions がないので何もしない）
function newsLock(on) {
  if (typeof $actions === 'undefined' || !$actions || !$actions.querySelectorAll) return;
  $actions.querySelectorAll('button').forEach((b) => { b.disabled = on; });
}

// 同じスラッグのお知らせ（ニュース・セミナーの分類）が事務所サイトにあれば、その番号を返す。
// 予約のあとで記録に失敗して押し直したとき、同じ投稿を直して2本目を作らないため
async function newsFindPost(slug) {
  if (!slug) return null;
  const list = await wp(`/wp/v2/posts?slug=${encodeURIComponent(slug)}&status=publish,future,draft,pending,private&context=edit&_fields=id,categories`);
  const hit = (Array.isArray(list) ? list : []).find((p) => (p.categories || []).some((c) => NEWS_CATS.includes(c)));
  return hit ? hit.id : null;
}

async function newsApprove(no, d) {
  if (newsApproving) return;
  newsApproving = true;
  newsLock(true);
  try { await newsApproveOnce(no, d); } finally { newsApproving = false; newsLock(false); }
}

async function newsApproveOnce(no, d) {
  // 画面を開いたあとに作り直されていたら、先生が読んだものと違うので、読み直してもらう
  try {
    const fresh = await ghGetRawJSON(`${NEWS_DIR}${no}.json`);
    if (fresh && (fresh['本文'] !== d['本文'] || fresh['タイトル'] !== d['タイトル'])) {
      alert('このお知らせは、画面を開いたあとに新しくなっています。最新の内容を表示し直しますので、もう一度ご確認ください。');
      return route(true);
    }
  } catch (_) {}
  const now = Date.now();
  const w = newsWhen(d['公開予定'], now);
  if (!confirm(`${newsJpWhen(w.iso)}に公開されるよう予約します。よろしいですか？`)) return;
  let post = null;
  try {
    const st = await newsLoad(); const e = newsObj(st[no]);
    if (e['状態'] !== '確認待ち') { alert('このお知らせはすでに処理されています。'); return route(); }
    busy('予約しています…');
    const id = e.wp_id || await newsFindPost(d['スラッグ']);
    const b = newsPostBody(d, { wp_id: id }, now);
    post = await wp(b.path, { method: 'POST', json: b.json });
    busy('記録しています…');
    await newsUpdate({ [no]: { '状態': post.status === 'publish' ? '公開済み' : '公開予定', wp_id: post.id, URL: post.link,
      '承認日時': nowJST(), '公開予定': w.iso } }, `アプリ：お知らせNo ${no} を承認`);
    alert(post.status === 'publish' ? '公開しました。' : `${newsJpWhen(w.iso)}に公開されます。`);
    location.hash = '#/';
  } catch (err) {
    alert(err.message === 'WPKEY' ? '事務所サイトのログイン名かアプリケーションパスワードが正しくないか、取り消されています（設定で入れ直してください）。' :
          err.message === 'KEY' ? 'GitHubの鍵が正しくないか、期限が切れています。' :
          post ? `事務所サイトには入りましたが、アプリの記録を残せませんでした（${err.message}）。電波の良いところで、もう一度「承認して予約」を押してください（同じ投稿を直すだけで、2本にはなりません）。` :
          '予約できませんでした：' + err.message);
    route();
  }
}

function newsOpenFix(no) {
  const box = document.getElementById('fixbox');
  box.innerHTML = `<div class="card"><h3>直してほしいところ</h3>
    <p class="muted">直してほしい点を書いてください（音声入力も使えます）。次のクラウドの作業（夕方）でClaudeが直して、もう一度届きます。</p>
    <textarea id="fixtext" placeholder="例：日付を本文の最初に。題をもう少し短く。"></textarea>
    <button class="btn" id="sendfix">送る</button></div>`;
  box.scrollIntoView({ behavior: 'smooth' });
  const send = document.getElementById('sendfix');
  send.onclick = async () => { // 続けて押しても1回だけ送る（2026-12-13。承認と同じ歯止めを使う）
    const text = document.getElementById('fixtext').value.trim();
    if (!text || newsApproving) return;
    newsApproving = true; send.disabled = true;
    try {
      await newsUpdate({ [no]: { '状態': '修正依頼', '修正依頼': text, '依頼日時': nowJST() } }, `アプリ：お知らせNo ${no} の修正依頼`);
      alert('修正をお願いしました。次のクラウドの作業（夕方）で直して届きます。'); location.hash = '#/';
    } catch (err) { alert('送れませんでした：' + err.message); }
    finally { newsApproving = false; send.disabled = false; }
  };
}

async function newsCancel(no, e) {
  if (!confirm('予約を取り消して、下書きに戻します。よろしいですか？')) return;
  try {
    busy('取り消しています…');
    await wp(`/wp/v2/posts/${e.wp_id}`, { method: 'POST', json: { status: 'draft' } });
    await newsUpdate({ [no]: { '状態': '確認待ち' } }, `アプリ：お知らせNo ${no} の予約を取り消し`);
    alert('下書きに戻しました。もう一度「承認して予約」を押すと、予約し直せます。'); route();
  } catch (err) { alert('取り消せませんでした：' + err.message); route(); }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { newsLists, newsWhen, newsJpWhen, newsIsoJST, newsPostBody, newsCard, newsApprove, newsOpenFix };
}
