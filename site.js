// ============================================================
// 花紋インサイト：事務所サイト（kamon-law.com）の直しの欄（2026-12-11）
// ・状態は GitHub の非公開の保管場所（kamon-insight）の 事務所サイトの直し.json。Mac の道具（site_work.py）と同じファイル
// ・先生がここで押せるのは、承認待ちの大きな直しの「承認する」「見送る」「直してほしい」だけ。本物に入れるのは Mac（15分ごとの同期のあと）
// ・画面の画像は Mac が 事務所サイトの直し/<ID>/ に置く（今の本物と、写しに入れたあと）
// ・名前はすべて site / SITE で始める（index.html の名前とぶつかると、アプリ全体が動かなくなるため）
// ============================================================
'use strict';
const SITE_FILE = '事務所サイトの直し.json';
const SITE_DIR = '事務所サイトの直し/';
const SITE_KAZU = '事務所サイトの数.json'; // 月ごとの問い合わせの数（Mac の kazu.py が毎月3日に書く。数だけ）
const SITE_ID = /^S-\d{8}-\d{2}$/;
const SITE_IMG = /^[A-Za-z0-9_\-前後]+\.(?:jpe?g|png)$/; // その直しのフォルダの中の画像の名前だけ（/ や .. を含まない）
const SITE_SIZE = { '大': '大きな直し', '小': '小さな直し' };
const SITE_STATUS = { '承認待ち': 'st-wait', '直しの依頼': 'st-wait', '反映済み': 'st-ok', '反映済み（記録待ち）': 'st-ok', '戻した': 'st-err', '止まった': 'st-err' };
const SITE_BUTTONS = ['承認する', '見送る', '直してほしい'];
let siteCache = null, siteLoadedAt = 0;
const siteImgs = {};

const siteEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const siteObj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

// 一覧：承認待ち（古い順）／週の報告（新しい週から）／それ以外の最近20件（新しい順）
function siteLists(state) {
  const all = siteObj(state && state['直し']);
  const ids = Object.keys(all).sort();
  const waiting = (id) => siteObj(all[id])['状態'] === '承認待ち';
  const weeks = siteObj(state && state['週の報告']);
  return {
    machi: ids.filter(waiting),
    hokoku: Object.keys(weeks).sort().reverse().map((week) => ({ week, ids: Array.isArray(weeks[week]) ? weeks[week].slice() : [] })),
    ichiran: ids.filter((id) => !waiting(id)).reverse().slice(0, 20),
  };
}

// 「2026-12-07」→「12/7（月）〜12/13（日）」（端末の時間帯によらない）
function siteWeekLabel(week) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(week || '');
  if (!m) return String(week || '');
  const a = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const b = new Date(a.getTime() + 6 * 86400000);
  const f = (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${'日月火水木金土'[d.getUTCDay()]}）`;
  return `${f(a)}〜${f(b)}`;
}

// Mac の書き方「2026-12-12 10:30」も、アプリの書き方「2026/12/12 10:15:00」も「12/12 10:30」に
function siteWhen(s) {
  const m = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(s || '');
  return m ? `${+m[2]}/${+m[3]} ${+m[4]}:${m[5]}` : '';
}

// 月の報告：数えた月はすべて、数えていない月は目安として新しい3か月まで（新しい月から）
function siteMonthRows(doc) {
  const months = Array.isArray(doc && doc['月']) ? doc['月'] : [];
  const start = String((doc && doc['数え始め']) || '');
  const label = (ym) => {
    const m = /^(\d{4})-(\d{2})$/.exec(ym || '');
    if (!m) return String(ym || '');
    const since = start.slice(0, 7) === ym ? `（${+start.slice(8, 10)}日から）` : '';
    return `${m[1]}年${+m[2]}月${since}`;
  };
  const rows = [];
  let notCounted = 0;
  for (const x of months) {
    const r = siteObj(x);
    if (r['数えた']) {
      rows.push({ ym: r['月'], label: label(r['月']), counted: true, kaisha: r['会社'], kojin: r['個人'], tel: r['電話のタップ'] });
    } else if (notCounted < 3) {
      notCounted++;
      rows.push({ ym: r['月'], label: label(r['月']), counted: false, note: `数えていない（目安：フォーム送信 ${+r['フォーム送信の目安'] || 0}）` });
    }
  }
  return rows;
}

function siteMonthTable(doc) {
  const rows = siteMonthRows(doc);
  const title = '<div class="section-title">月の報告（サイトからの会社の問い合わせ）</div>';
  if (!rows.length) {
    return title + '<div class="card empty"><strong>まだありません</strong>問い合わせを数える設定を公開すると、次の月の3日から毎月ここに出ます。</div>';
  }
  const td = 'style="padding:6px 4px;border-bottom:1px solid var(--line);text-align:right"';
  const tdl = 'style="padding:6px 4px;border-bottom:1px solid var(--line)"';
  let h = '<div class="card"><table style="width:100%;border-collapse:collapse;font-size:14.5px">'
    + `<tr><th ${tdl}>月</th><th ${td}>会社</th><th ${td}>個人</th><th ${td}>電話</th></tr>`;
  for (const r of rows) {
    h += r.counted
      ? `<tr><td ${tdl}>${siteEsc(r.label)}</td><td ${td}><strong>${siteEsc(r.kaisha)}</strong></td><td ${td}>${siteEsc(r.kojin)}</td><td ${td}>${siteEsc(r.tel)}</td></tr>`
      : `<tr><td ${tdl}>${siteEsc(r.label)}</td><td colspan="3" class="muted" ${tdl}>${siteEsc(r.note)}</td></tr>`;
  }
  h += '</table><div class="muted" style="margin-top:8px">会社＝問い合わせフォームで「法人・経営者の方」を選んで送れたもの。電話＝電話番号のリンクを押した回数（会社か個人かは分かりません）。'
    + (siteWhen(doc && doc['更新']) ? `更新 ${siteEsc(siteWhen(doc['更新']))}` : '') + '</div></div>';
  return title + h;
}

function siteChips(e) {
  const size = SITE_SIZE[e['大小']];
  return (size ? `<span class="chip">${size}</span>` : '')
    + (e['状態'] ? `<span class="chip ${SITE_STATUS[e['状態']] || ''}">${siteEsc(e['状態'])}</span>` : '');
}

function siteCard(id, e) {
  e = siteObj(e);
  const when = e['反映日時'] ? '入れた：' + siteWhen(e['反映日時']) : siteWhen(e['依頼日時']);
  return `<a class="card" href="#/site/${encodeURIComponent(id)}">
    <div class="chips">${siteChips(e)}<span class="muted">${siteEsc(when)}</span></div>
    <h3>${siteEsc(e['題'] || id)}</h3></a>`;
}

function siteBanner(e) {
  const r = e['結果'] ? `<div class="note">${siteEsc(e['結果'])}</div>` : '';
  switch (e['状態']) {
    case '承認待ち':
      return '<div class="banner warn">「承認する」を押すと、Mac が次に同期するとき（15分ごと）に事務所サイトに入れます。入れる前に丸ごと控え、入れたあとに確かめ、おかしければすぐ元に戻してお知らせします。</div>';
    case '直しの依頼':
      return `<div class="banner warn"><b>直しをお願い済みです</b>（次に Claude と事務所サイトの作業をするときに直し、写しで確かめてから、もう一度お願いします）<div class="note">${siteEsc(e['直しの依頼'])}</div></div>`;
    case '承認': return '<div class="banner">承認済みです。Mac が次に同期するときに事務所サイトに入れます。</div>';
    case '承認不要': return '<div class="banner">小さな直しなので、承認はいりません。Mac が次に同期するときに事務所サイトに入れます。</div>';
    case '反映済み':
    case '反映済み（記録待ち）': return `<div class="banner ok">事務所サイトに入れました（${siteEsc(siteWhen(e['反映日時']))}）。${r}</div>`;
    case '戻した': return `<div class="banner err"><b>元に戻しました</b>${r}</div>`;
    case '止まった': return `<div class="banner err"><b>止まりました</b>${r}</div>`;
    case '見送り': return '<div class="banner">見送りました（事務所サイトには入れません）。</div>';
    case '写しで確認中': return '<div class="banner">Claude が試し用の写しで確かめています。</div>';
    default: return r ? `<div class="banner">${r}</div>` : '';
  }
}

// 前と後：両方が画像の名前なら画面の見比べ（開いたときに読む）、後だけが画像なら新しいページの画面、そうでなければ文
function sitePair(p, imgBase) {
  p = siteObj(p);
  const isImg = (v) => typeof v === 'string' && SITE_IMG.test(v);
  if (isImg(p['前']) && isImg(p['後'])) {
    const fig = (v, label) => `<figure><figcaption>${label}</figcaption><img alt="${label}" data-src="${siteEsc(imgBase + v)}"></figure>`;
    return `<details class="card site-shot"><summary>画面で見比べる：${siteEsc(p['説明'] || '')}</summary>
      <div class="site-pair">${fig(p['前'], '今')}${fig(p['後'], '直したあと')}</div>
      <p class="muted">画像を押すと大きく見られます。</p></details>`;
  }
  if (isImg(p['後'])) {  // 新しいページ：今はない。前は文、後だけ画面
    return `<details class="card site-shot"><summary>画面で見る：${siteEsc(p['説明'] || '')}</summary>
      <div class="site-label">今</div><div class="note">${siteEsc(p['前'])}</div>
      <div class="site-pair site-single"><figure><figcaption>直したあと</figcaption><img alt="直したあと" data-src="${siteEsc(imgBase + p['後'])}"></figure></div>
      <p class="muted">画像を押すと大きく見られます。</p></details>`;
  }
  return `<div class="card">${p['説明'] ? `<h3>${siteEsc(p['説明'])}</h3>` : ''}
    <div class="site-label">今</div><div class="note">${siteEsc(p['前'])}</div>
    <div class="site-label">直したあと</div><div class="note">${siteEsc(p['後'])}</div></div>`;
}

function siteDetail(id, e, imgBase) {
  e = siteObj(e);
  let h = `<a class="back" href="#/site">‹ 事務所サイトの直しへ</a>
    <div class="chips">${siteChips(e)}<span class="muted">${siteEsc(id)}</span></div>
    <h2 class="site-h">${siteEsc(e['題'] || id)}</h2>`;
  h += siteBanner(e);
  if (e['理由']) h += `<div class="card"><h3>なぜ直すか</h3><div class="note">${siteEsc(e['理由'])}</div></div>`;
  const pairs = Array.isArray(e['前と後']) ? e['前と後'] : [];
  if (pairs.length) h += '<div class="section-title">今と、直したあと</div>' + pairs.map((p) => sitePair(p, imgBase)).join('');
  const url = e['写しのURL'];
  if (typeof url === 'string' && /^https:\/\/[^\s"'<>]+$/.test(url)) {
    h += `<p class="muted"><a href="${siteEsc(url)}" target="_blank" rel="noopener noreferrer">試し用の写しで見る</a>（開くときに、写しのユーザー名とパスワードを聞かれます）</p>`;
  }
  if (e['広告ルール']) h += `<details class="card"><summary>広告ルールの確認</summary><div class="note">${siteEsc(e['広告ルール'])}</div></details>`;
  return h + '<div id="sitefix"></div>';
}

// ボタンは承認待ちのときだけ
function siteButtons(e) {
  if (siteObj(e)['状態'] !== '承認待ち') return '';
  return `<div class="row"><button class="btn sub" id="sfix">${SITE_BUTTONS[2]}</button><button class="btn ok" id="sok">${SITE_BUTTONS[0]}</button></div>
    <div class="row"><button class="btn sub" id="sskip" style="flex:1;font-size:14px;padding:8px">${SITE_BUTTONS[1]}（入れない）</button></div>`;
}

// 状態を書きかえる：読み直して、自分の1件だけを変える（Mac と同時に書いてもぶつからないように。index.html の updateState と同じ作り）。
// 画面を開いたあとに、その1件の状態や依頼の日時が変わっていたら（Claude が頼み直したなど）、先生が見たものと違うので書かない。
async function siteUpdate(id, changes, expect) {
  for (let i = 0; i < 4; i++) {
    const { data, sha } = await ghGetJSON(SITE_FILE);
    const st = siteObj(data);
    st['直し'] = siteObj(st['直し']);
    const cur = st['直し'][id];
    if (!cur) throw new Error('この直しが見つかりません。開き直してください');
    for (const [k, v] of Object.entries(expect || {})) {
      if ((cur[k] ?? null) !== (v ?? null)) throw new Error('この直しは、画面を開いたあとに新しくなっています。開き直して、もう一度ご確認ください');
    }
    st['直し'][id] = { ...cur, ...changes };
    try {
      await ghPutJSON(SITE_FILE, st, sha, `アプリ：事務所サイトの直し ${id}（${changes['状態'] || ''}）`);
      siteCache = st; siteLoadedAt = Date.now();
      return st;
    } catch (err) {
      if (err.message !== 'CONFLICT') throw err;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw new Error('保存がぶつかりました。もう一度押してください');
}

// ---------- ここから下は画面（ブラウザだけで使う。index.html の部品を使う） ----------
async function siteLoad(force) {
  if (force || !siteCache || Date.now() - siteLoadedAt > 3 * 60 * 1000) {
    siteCache = siteObj(await ghGetRawJSON(SITE_FILE)); // まだファイルがないときは空
    siteLoadedAt = Date.now();
  }
  return siteCache;
}
function siteReset() { siteCache = null; }
const siteErr = (e) => (e && e.message === 'KEY' ? 'GitHubの鍵が正しくないか、期限が切れています' : (e && e.message) || '');

// 記事の一覧の上（承認待ちがあるとき）と下（それ以外）に、事務所サイトの欄への入口を出す
async function siteHome() {
  let s;
  try { s = await siteLoad(); } catch (_) { return; } // 読めなくても記事の一覧はそのまま
  const top = document.getElementById('sitetop'), bottom = document.getElementById('sitebottom');
  if (!top || !bottom) return; // 読み込みのあいだに別の画面へ移った
  const L = siteLists(s), all = siteObj(s['直し']);
  if (L.machi.length) {
    top.innerHTML = `<div class="section-title">事務所サイトの直しの承認をお願いします（${L.machi.length}件）</div>`
      + L.machi.map((id) => siteCard(id, all[id])).join('');
  }
  bottom.innerHTML = '<div class="section-title">事務所サイト</div><a class="card" href="#/site"><h3>月の報告（会社の問い合わせ）と、直しの記録</h3></a>';
}

async function siteRenderList(force) {
  hideActions();
  if (!siteCache) $view.innerHTML = '<div class="loading">読み込み中…</div>';
  let s;
  try { s = await siteLoad(force); }
  catch (e) { $view.innerHTML = `<a class="back" href="#/">‹ 一覧へ</a><div class="banner err">読み込めませんでした（${siteEsc(siteErr(e))}）。電波の良いところで右上の↻を押してください。</div>`; return; }
  let kazu = null;
  try { kazu = await ghGetRawJSON(SITE_KAZU); } catch (_) {} // 読めなくても直しの一覧は出す
  if (location.hash !== '#/site') return;
  const L = siteLists(s), all = siteObj(s['直し']);
  let h = '<a class="back" href="#/">‹ 一覧へ</a>';
  h += `<div class="section-title">承認をお願いします（${L.machi.length}件）</div>`;
  h += L.machi.length ? L.machi.map((id) => siteCard(id, all[id])).join('')
    : '<div class="card empty"><strong>承認待ちの直しはありません</strong>大きな直しは、Claude が写しで確かめたあとに届きます。</div>';
  h += siteMonthTable(kazu);
  for (const w of L.hokoku.slice(0, 4)) {
    h += `<div class="section-title">${siteEsc(siteWeekLabel(w.week))}に入れた小さな直し（${w.ids.length}件）</div>` + w.ids.map((id) => siteCard(id, all[id])).join('');
  }
  if (L.ichiran.length) h += '<div class="section-title">これまでの直し</div>' + L.ichiran.map((id) => siteCard(id, all[id])).join('');
  $view.innerHTML = h;
}

async function siteRenderItem(raw) {
  hideActions();
  let id = '';
  try { id = decodeURIComponent(raw || ''); } catch (_) {}
  if (!SITE_ID.test(id)) { location.hash = '#/site'; return; }
  if (!siteCache) $view.innerHTML = '<div class="loading">読み込み中…</div>';
  let s;
  try {
    s = await siteLoad();
    if (!siteObj(s['直し'])[id]) s = await siteLoad(true); // 知らせから開いたときなど、まだ手元にない直し
  } catch (e) { $view.innerHTML = `<a class="back" href="#/site">‹ 事務所サイトの直しへ</a><div class="banner err">読み込めませんでした（${siteEsc(siteErr(e))}）。電波の良いところで右上の↻を押してください。</div>`; return; }
  if (location.hash !== '#/site/' + raw) return;
  const e = siteObj(s['直し'])[id];
  if (!e) { $view.innerHTML = '<a class="back" href="#/site">‹ 事務所サイトの直しへ</a><div class="banner err">この直しが見つかりません。</div>'; return; }
  $view.innerHTML = siteDetail(id, e, SITE_DIR + id + '/');
  siteWatchImages($view);
  const b = siteButtons(e);
  if (!b) return;
  $actions.innerHTML = b; $actions.hidden = false;
  const expect = { '状態': '承認待ち', '依頼日時': e['依頼日時'] ?? null };
  document.getElementById('sok').onclick = () => siteDecide(id, e, expect, true);
  document.getElementById('sskip').onclick = () => siteDecide(id, e, expect, false);
  document.getElementById('sfix').onclick = () => siteOpenFix(id, expect);
}

async function siteDecide(id, e, expect, ok) {
  const title = e['題'] || id;
  if (!confirm(ok ? `「${title}」を承認します。Mac が次に同期するとき（15分ごと）に事務所サイトに入れます。よろしいですか？`
    : `「${title}」は事務所サイトに入れずに見送ります。よろしいですか？`)) return;
  busy('保存しています…');
  try {
    await siteUpdate(id, ok ? { '状態': '承認', '承認日時': nowJST() } : { '状態': '見送り' }, expect);
    alert(ok ? '承認しました。事務所サイトに入れたら、この欄が「反映済み」になります。' : '見送りました。');
    location.hash = '#/site';
  } catch (err) {
    alert('保存できませんでした：' + siteErr(err));
    siteReset(); siteRenderItem(encodeURIComponent(id));
  }
}

function siteOpenFix(id, expect) {
  const box = document.getElementById('sitefix');
  if (!box) return;
  box.innerHTML = `<div class="card"><h3>直してほしいところ</h3>
    <p class="muted">直してほしい点を書いてください（音声入力も使えます）。次に Claude と事務所サイトの作業をするときに直し、写しで確かめてから、もう一度お願いします。</p>
    <textarea id="sitefixtext" placeholder="例：見出しをもっと短く。料金の表は今のままにしてください。"></textarea>
    <button class="btn" id="sitesendfix">送る</button></div>`;
  box.scrollIntoView({ behavior: 'smooth' });
  document.getElementById('sitesendfix').onclick = async () => {
    const text = document.getElementById('sitefixtext').value.trim();
    if (!text) return;
    try {
      await siteUpdate(id, { '状態': '直しの依頼', '直しの依頼': text }, expect);
      alert('直しをお願いしました。'); location.hash = '#/site';
    } catch (err) { alert('送れませんでした：' + siteErr(err)); }
  };
}

// 画面の画像は、見比べの欄を開いたときに読む（電波と通信量のため）。保管場所が非公開なので、鍵をつけて読んで表示する
function siteWatchImages(root) {
  root.querySelectorAll('details.site-shot').forEach((d) => {
    d.addEventListener('toggle', () => { if (d.open) d.querySelectorAll('img[data-src]').forEach(siteShowImage); });
  });
}
function siteShowImage(img) {
  const path = img.getAttribute('data-src');
  img.removeAttribute('data-src');
  if (!siteImgs[path]) {
    siteImgs[path] = gh('/contents/' + encPath(path), {}, 'application/vnd.github.raw+json')
      .then((res) => { if (!res.ok) throw new Error('HTTP ' + res.status); return res.blob(); })
      .then((blob) => URL.createObjectURL(blob));
    siteImgs[path].catch(() => { delete siteImgs[path]; });
  }
  siteImgs[path].then(
    (url) => { img.src = url; img.onclick = () => siteZoom(url); },
    () => { const t = document.createElement('div'); t.className = 'muted'; t.textContent = '画像を読み込めませんでした。開き直してください。'; img.replaceWith(t); });
}
function siteZoom(url) {
  const z = document.createElement('div');
  z.className = 'site-zoom';
  z.innerHTML = '<p>閉じるときは、どこかを押してください</p>';
  const img = document.createElement('img');
  img.src = url; img.alt = '';
  z.appendChild(img);
  z.onclick = () => z.remove();
  document.body.appendChild(z);
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('hashchange', () => document.querySelectorAll('.site-zoom').forEach((z) => z.remove()));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { siteLists, siteWeekLabel, siteWhen, siteMonthRows, siteMonthTable, siteCard, siteDetail, siteButtons, siteUpdate };
}
