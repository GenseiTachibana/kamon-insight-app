// news.js（事務所サイトのお知らせの欄）のテスト。動かし方：node test_news.js（GitHub・WordPress にはつながない）
'use strict';
const assert = require('node:assert');
const n = require('./news.js');
global.store = { get: () => null, set() {}, del() {} }; // index.html の「保存（このiPhoneの中だけ）」の代わり

const JST = (s) => Date.parse(s + '+09:00'); // '2026-12-22T11:00:00' → その日本時間のミリ秒

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('一覧：確認待ちと修正依頼と公開予定は公開予定の早い順、公開済みは新しい5件', () => {
  const st = {
    '1': { '状態': '確認待ち', '公開予定': '2027-02-01T10:00:00+09:00' },
    '2': { '状態': '確認待ち', '公開予定': '2027-01-01T10:00:00+09:00' },
    '3': { '状態': '修正依頼', '公開予定': '2027-03-01T10:00:00+09:00' },
    '4': { '状態': '公開予定', '公開予定': '2026-12-26T10:00:00+09:00' },
  };
  for (let i = 0; i < 7; i++) st[String(10 + i)] = { '状態': '公開済み', '公開予定': `2026-0${i + 1}-01T10:00:00+09:00` };
  const L = n.newsLists(st);
  assert.deepStrictEqual(L.machi, ['2', '1']);
  assert.deepStrictEqual(L.shusei, ['3']);
  assert.deepStrictEqual(L.yotei, ['4']);
  assert.deepStrictEqual(L.sumi, ['16', '15', '14', '13', '12']);
});

test('一覧：中身が空・壊れていても止まらない', () => {
  assert.deepStrictEqual(n.newsLists(null), { machi: [], shusei: [], yotei: [], sumi: [] });
  assert.deepStrictEqual(n.newsLists({ '1': null }).machi, []);
});

test('公開の時刻：公開予定が5分より先なら、その時刻', () => {
  const now = JST('2026-12-31T09:00:00');
  assert.strictEqual(n.newsWhen('2027-01-01T10:00:00+09:00', now).gmt, '2027-01-01T01:00:00');
});

test('公開の時刻：公開予定を過ぎて承認したら、次の10:00（すぐには出さない）', () => {
  const w = n.newsWhen('2026-12-22T10:00:00+09:00', JST('2026-12-22T11:00:00'));
  assert.strictEqual(w.gmt, '2026-12-23T01:00:00');
  assert.strictEqual(w.iso, '2026-12-23T10:00:00+09:00');
});

test('公開の時刻：9:57 に承認して公開予定が10:00なら、5分より近いので次の日の10:00', () => {
  assert.strictEqual(n.newsWhen('2026-12-26T10:00:00+09:00', JST('2026-12-26T09:57:00')).gmt, '2026-12-27T01:00:00');
});

test('公開の時刻：夜中（日本時間 0:30）に過ぎた分を承認したら、その日の10:00', () => {
  assert.strictEqual(n.newsWhen('2027-01-01T10:00:00+09:00', JST('2027-01-02T00:30:00')).gmt, '2027-01-02T01:00:00');
});

test('入れる中身：wp_id がなければ新しく作る。お知らせの分類・予約・画像なし', () => {
  const d = { 'タイトル': '年末年始の休業のお知らせ', '本文': '<p>本文</p>', 'スラッグ': 'nenmatsu-2026', '分類ID': 21,
    '公開予定': '2026-12-26T10:00:00+09:00' };
  const b = n.newsPostBody(d, {}, JST('2026-12-24T20:00:00'));
  assert.strictEqual(b.path, '/wp/v2/posts');
  assert.deepStrictEqual(b.json.categories, [21]);
  assert.strictEqual(b.json.status, 'future');
  assert.strictEqual(b.json.date_gmt, '2026-12-26T01:00:00');
  assert.strictEqual(b.json.title, '年末年始の休業のお知らせ');
  assert.strictEqual(b.json.content, '<p>本文</p>');
  assert.strictEqual(b.json.slug, 'nenmatsu-2026');
  assert.ok(!('featured_media' in b.json));
});

test('入れる中身：wp_id があれば同じ投稿を直す（2本目を作らない）', () => {
  const d = { 'タイトル': 't', '本文': 'b', 'スラッグ': 's', '分類ID': 22, '公開予定': '2027-01-01T10:00:00+09:00' };
  const b = n.newsPostBody(d, { wp_id: 99 }, JST('2026-12-24T20:00:00'));
  assert.strictEqual(b.path, '/wp/v2/posts/99');
  assert.deepStrictEqual(b.json.categories, [22]);
});

test('カード：タイトルの < や & は文字のまま出る', () => {
  const h = n.newsCard('7', { 'タイトル': 'A<b>&', '状態': '確認待ち', '公開予定': '2027-01-01T10:00:00+09:00' });
  assert.ok(h.includes('A&lt;b&gt;&amp;'));
  assert.ok(!h.includes('<b>'));
  assert.ok(h.includes('href="#/n/7"'));
});

test('日付の見せ方：日本時間で「1月1日（金）10:00」', () => {
  assert.strictEqual(n.newsJpWhen('2027-01-01T10:00:00+09:00'), '1月1日（金）10:00');
});

// ---------- 承認の流れ（偽の GitHub と WordPress。index.html の道具を global に置いて、news.js の newsApprove をそのまま動かす） ----------
function fakeEnv({ putFails = 0, existing = [] } = {}) {
  const st = { '1': { '状態': '確認待ち', 'タイトル': '年末年始の休業のお知らせ', '公開予定': '2026-12-26T10:00:00+09:00', 'ファイル': 'お知らせ/下書き/a.md' } };
  const d = { 'No': '1', 'タイトル': '年末年始の休業のお知らせ', 'スラッグ': 'nenmatsu-2026', '分類ID': 21, '本文': '<p>本文</p>',
    '確認用HTML': '<p>本文</p>', '公開予定': '2099-12-26T10:00:00+09:00' };
  const log = { creates: 0, posts: [], confirms: 0, alerts: [] };
  const posts = existing.slice();
  let fails = putFails;
  let nextId = 77;
  global.ghGetRawJSON = async (p) => (p === 'お知らせの状態.json' ? JSON.parse(JSON.stringify(st)) : p === 'お知らせ/公開用/1.json' ? d : null);
  global.ghGetJSON = async () => ({ data: JSON.parse(JSON.stringify(st)), sha: 'x' });
  global.ghPutJSON = async (p, data) => { if (fails > 0) { fails--; throw new Error('SAVE 500'); } Object.assign(st, JSON.parse(JSON.stringify(data))); };
  global.wp = async (path, opts = {}) => {
    if (!opts.method) { // 探す（GET）
      const m = path.match(/[?&]slug=([^&]+)/);
      return posts.filter((x) => m && x.slug === decodeURIComponent(m[1]));
    }
    log.posts.push(path);
    if (path === '/wp/v2/posts') {
      log.creates++;
      const p = { id: nextId++, slug: opts.json.slug, categories: opts.json.categories, status: 'future', link: 'https://kamon-law.com/?p=1' };
      posts.push(p); return p;
    }
    const p = posts.find((x) => x.id === Number(path.split('/').pop()));
    return { ...p, status: 'future' };
  };
  global.confirm = () => { log.confirms++; return true; };
  global.alert = (m) => { log.alerts.push(m); };
  global.busy = () => {}; global.route = () => {}; global.nowJST = () => '2026/12/24 20:00:00';
  global.location = { hash: '' };
  return { st, d, log };
}

test('承認を続けて2回押しても、確認は1回・投稿は1本（最後の見直し I2）', async () => {
  const { d, log, st } = fakeEnv();
  await Promise.all([n.newsApprove('1', d), n.newsApprove('1', d)]);
  assert.strictEqual(log.confirms, 1);
  assert.strictEqual(log.creates, 1);
  assert.strictEqual(st['1']['状態'], '公開予定');
});

test('予約のあとで記録に失敗したら、その旨を出し、押し直すと同じ投稿を直す（最後の見直し I1）', async () => {
  const { d, log, st } = fakeEnv({ putFails: 1 });
  await n.newsApprove('1', d);
  assert.strictEqual(log.creates, 1);
  assert.ok(log.alerts.some((m) => m.includes('記録を残せませんでした')), log.alerts.join(' / '));
  assert.strictEqual(st['1']['状態'], '確認待ち');
  await n.newsApprove('1', d);
  assert.strictEqual(log.creates, 1);
  assert.deepStrictEqual(log.posts, ['/wp/v2/posts', '/wp/v2/posts/77']);
  assert.strictEqual(st['1'].wp_id, 77);
  assert.strictEqual(st['1']['状態'], '公開予定');
});

test('予約のあとで記録に失敗したときの字に、ほかのボタンを押す前にもう一度承認を、と入る（2026-12-24）', async () => {
  const { d, log } = fakeEnv({ putFails: 1 });
  await n.newsApprove('1', d);
  assert.match(log.alerts[0], /残せませんでした（SAVE 500）。電波の良いところで、ほかのボタンを押す前に、もう一度「承認して予約」を押してください（同じ投稿を直すだけで、2本にはなりません）。$/);
});

test('同じスラッグでも、お知らせの分類でない投稿は使わない', async () => {
  const { d, log } = fakeEnv({ existing: [{ id: 5, slug: 'nenmatsu-2026', categories: [1] }] });
  await n.newsApprove('1', d);
  assert.deepStrictEqual(log.posts, ['/wp/v2/posts']);
});

test('修正依頼：「送る」を続けて2回押しても、依頼は1回（2026-12-13）', async () => {
  const els = {}; const el = () => ({ innerHTML: '', value: '', disabled: false, onclick: null, scrollIntoView() {} });
  let puts = 0, state = { '3': { '状態': '確認待ち' } };
  Object.assign(globalThis, {
    document: { getElementById: (id) => (els[id] ||= el()), querySelectorAll: () => [] },
    ghGetJSON: async () => { await new Promise((r) => setTimeout(r, 1)); return { data: JSON.parse(JSON.stringify(state)), sha: 's' }; },
    ghPutJSON: async (path, st) => { await new Promise((r) => setTimeout(r, 1)); puts++; state = st; },
    nowJST: () => '2026/12/13 18:00:00', alert: () => {}, location: { hash: '' },
  });
  n.newsOpenFix('3');
  document.getElementById('fixtext').value = '日付を最初に';
  await Promise.all([els.sendfix.onclick(), els.sendfix.onclick()]);
  assert.strictEqual(puts, 1);
  assert.strictEqual(state['3']['状態'], '修正依頼');
});

// ---------- 古い画面からの押し（2026-12-24 追加。もう1台で承認したあとの「直してほしい」「予約を取り消す」で、記録と予約を書き替えない） ----------
// 画面を no.1 で開いたところから始める。GitHub は記録の版つき（版が違えば CONFLICT）。change(記録) で、もう1台が書いたことにする
async function openNews(entry, hako = {}) { // hako：端末の中の保存（前の画面のものを渡すと、アプリを閉じて開き直した形）
  const els = {}; const el = (id) => (els[id] ||= { innerHTML: '', value: '', hidden: false, disabled: false, onclick: null, scrollIntoView() {}, querySelectorAll: () => [] });
  const copy = (x) => JSON.parse(JSON.stringify(x)); const G = { rec: { '1': entry }, ver: 1, puts: 0, beforePut: null, lost: false, err: '' }; const log = { posts: [], alerts: [], routes: 0 };
  const change = (patch) => { G.rec = { ...G.rec, '1': { ...G.rec['1'], ...patch } }; G.ver++; };
  const d = { 'No': '1', 'タイトル': '年末年始の休業のお知らせ', 'スラッグ': 'nenmatsu-2026', '分類': 'ニュース', '分類ID': 21, '本文': '<p>本文</p>', '公開予定': '2099-12-26T10:00:00+09:00' };
  Object.assign(globalThis, {
    document: { getElementById: el }, $view: el('view'), $actions: el('actions'), location: { hash: '#/n/1' },
    hideActions: () => { el('actions').hidden = true; el('actions').innerHTML = ''; },
    busy: (m) => { el('actions').innerHTML = m; el('actions').hidden = false; },
    route: () => { log.routes++; return n.newsRenderItem('1'); },
    ghGetRawJSON: async (p) => { if (G.err) throw new Error(G.err); return copy(p === 'お知らせの状態.json' ? G.rec : d); },
    ghGetJSON: async () => ({ data: copy(G.rec), sha: G.ver }),
    ghPutJSON: async (p, data, sha) => {
      if (G.beforePut) { const f = G.beforePut; G.beforePut = null; f(); }
      if (sha !== G.ver) throw new Error('CONFLICT');
      G.rec = copy(data); G.ver++; G.puts++;
      if (G.lost) { G.lost = false; throw new Error('Load failed'); } // 書けたのに、返事だけ途切れた
    },
    wp: async (path, o = {}) => { log.posts.push(path + ' ' + (o.json || {}).status); return { id: 77 }; },
    confirm: () => true, alert: (m) => { log.alerts.push(m); }, nowJST: () => '2026/12/24 20:00:00',
    store: { get: (k) => hako[k] || null, set: (k, v) => { hako[k] = String(v); }, del: (k) => { delete hako[k]; } },
  });
  await n.newsRenderItem('1');
  const buttons = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 1)); return el('actions').hidden ? '' : el('actions').innerHTML; };
  const fix = async (text) => { el('fix').onclick(); if (text !== undefined) el('fixtext').value = text; await el('sendfix').onclick(); };
  return { G, log, hako, change, el, buttons, fix, rec: () => JSON.stringify(G.rec) };
}
const SUMI = 'このお知らせはすでに処理されています。';
const MODORI = '予約はもう取り消されていて、下書きに戻っています。';
const YOYAKU = { '状態': '公開予定', wp_id: 77, '公開予定': '2099-12-26T10:00:00+09:00' }; // もう1台で承認した記録

test('古い画面：承認済みになったお知らせに「直してほしい」を送っても、記録は変わらず、断って今の状態の画面にする', async () => {
  const t = await openNews({ '状態': '確認待ち' });
  t.change(YOYAKU); const before = t.rec();
  await t.fix('日付を最初に');
  assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 0);
  assert.strictEqual(t.log.alerts.length, 1); assert.ok(t.log.alerts[0].startsWith(SUMI), t.log.alerts[0]);
  const b = await t.buttons();
  assert.match(b, /予約を取り消す/); assert.doesNotMatch(b, /直してほしい/);
  // 文は残り、取り消してから、もう一度送れる
  await t.el('cancel').onclick(); await t.buttons();
  t.el('fixtext').value = ''; t.el('fix').onclick();
  assert.strictEqual(t.el('fixtext').value, '日付を最初に');
  await t.el('sendfix').onclick();
  assert.strictEqual(t.G.rec['1']['修正依頼'], '日付を最初に');
});

test('古い画面：取り消したあと・別の番号に替わったあとの「予約を取り消す」は、事務所サイトに書かずに断る', async () => {
  for (const now of [{ '状態': '確認待ち' }, { '状態': '確認待ち', wp_id: 99 }, { '状態': '修正依頼' }, { '状態': '公開済み' }, { wp_id: 99 }]) {
    const t = await openNews({ ...YOYAKU });
    t.change(now); const before = t.rec();
    await t.el('cancel').onclick();
    assert.deepStrictEqual(t.log.posts, [], JSON.stringify(now));
    assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 0);
    assert.deepStrictEqual(t.log.alerts, [SUMI + (now['状態'] === '確認待ち' && !now.wp_id ? MODORI : '')]); assert.strictEqual(t.log.routes, 1);
  }
});

test('ぶつかり：お知らせの「直してほしい」を読んでから書くまでに承認されたら、読み直して断る', async () => {
  const t = await openNews({ '状態': '確認待ち' });
  let after; t.G.beforePut = () => { t.change(YOYAKU); after = t.rec(); };
  await t.fix('日付を最初に');
  assert.strictEqual(t.rec(), after); assert.strictEqual(t.G.puts, 0);
  assert.ok(t.log.alerts[0].startsWith(SUMI), t.log.alerts[0]);
});

test('ぶつかり：お知らせの「予約を取り消す」の途中で、もう1台が修正依頼まで進めていたら、その記録を変えない', async () => {
  const t = await openNews({ ...YOYAKU });
  let after; t.G.beforePut = () => { t.change({ '状態': '修正依頼', '修正依頼': '題を短く' }); after = t.rec(); };
  await t.el('cancel').onclick();
  assert.strictEqual(t.rec(), after); assert.strictEqual(t.G.puts, 0);
  assert.deepStrictEqual(t.log.alerts, [SUMI]);
});

test('ぶつかり：お知らせの「予約を取り消す」の途中で「公開済み」と記録されても、下書きに戻したとおりに記録する', async () => {
  const t = await openNews({ ...YOYAKU });
  t.G.beforePut = () => t.change({ '状態': '公開済み' });
  await t.el('cancel').onclick();
  assert.deepStrictEqual(t.log.posts, ['/wp/v2/posts/77 draft']); assert.strictEqual(t.G.rec['1']['状態'], '確認待ち');
});

test('返事だけ途切れて、もう一度「送る」：前のお知らせの依頼が届いていれば、断らずに終わり、済んだ文を残さない', async () => {
  const t = await openNews({ '状態': '確認待ち' });
  t.G.lost = true; await t.fix('日付を最初に');
  assert.match(t.log.alerts[0], /送れませんでした/); const before = t.rec();
  await t.el('sendfix').onclick();
  assert.match(t.log.alerts[1], /^修正をお願いしました/); assert.strictEqual(location.hash, '#/');
  assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 1);
  t.change({ '状態': '確認待ち' }); t.el('fixtext').value = ''; n.newsOpenFix('1');
  assert.strictEqual(t.el('fixtext').value, ''); // 直って届いたあと、済んだ依頼を欄に出さない
});

test('断りの字：お知らせの「直してほしい」は、送っていないことと、次に押すボタンを、今の状態に合わせて伝える', async () => {
  for (const [now, ji, nai] of [
    [YOYAKU, /この依頼は送っていません。.*「予約を取り消す」を押してから、もう一度「直してほしい」.*文は残してあります/, /先のご依頼/],
    [{ '状態': '修正依頼', '修正依頼': '先の文' }, /先のご依頼をClaudeが直しています。この依頼は送っていません。.*文は残してあります/, /取り消す/],
    [{ '状態': '公開済み', wp_id: 77 }, /この依頼は送っていません。$/, /残してあります/],
  ]) {
    const t = await openNews({ '状態': '確認待ち' });
    t.change(now); const before = t.rec();
    await t.fix('あとの文');
    assert.strictEqual(t.rec(), before); assert.strictEqual(t.log.alerts.length, 1);
    assert.ok(t.log.alerts[0].startsWith(SUMI), t.log.alerts[0]); assert.match(t.log.alerts[0], ji); assert.doesNotMatch(t.log.alerts[0], nai);
  }
});

test('返事だけ途切れて、もう一度「予約を取り消す」：事務所サイトに書かず、もう下書きに戻っていることを伝える', async () => {
  const t = await openNews({ ...YOYAKU });
  t.G.lost = true; const osu = t.el('cancel').onclick; await osu(); await t.buttons();
  assert.strictEqual(t.log.alerts[0], '取り消せませんでした：Load failed'); const before = t.rec();
  await osu();
  assert.deepStrictEqual(t.log.posts, ['/wp/v2/posts/77 draft']); assert.strictEqual(t.rec(), before);
  assert.strictEqual(t.log.alerts[1], SUMI + MODORI); assert.match(await t.buttons(), /承認して予約/);
});

test('「予約を取り消す」で今の記録を読めないとき：事務所サイトに書かず、予約をまだ取り消していないことを伝える', async () => {
  for (const [err, ji] of [['KEY', /GitHubの鍵が正しくないか、期限が切れています。/], ['Load failed', /今の記録を読めませんでした（Load failed）。/]]) {
    const t = await openNews({ ...YOYAKU });
    t.G.err = err; await t.el('cancel').onclick();
    assert.deepStrictEqual(t.log.posts, []); assert.strictEqual(t.G.puts, 0);
    assert.match(t.log.alerts[0], ji); assert.match(t.log.alerts[0], /公開の予約はまだ取り消していません。.*下書きに戻してください。$/);
  }
});

test('ふつうの使い方：お知らせの依頼と「予約を取り消す」は、今までどおり', async () => {
  const a = await openNews({ '状態': '確認待ち' });
  await a.fix('日付を最初に');
  assert.strictEqual(a.G.rec['1']['状態'], '修正依頼'); assert.match(a.log.alerts[0], /修正をお願いしました/); assert.strictEqual(location.hash, '#/');
  const b = await openNews({ ...YOYAKU });
  await b.el('cancel').onclick();
  assert.deepStrictEqual(b.log.posts, ['/wp/v2/posts/77 draft']);
  assert.strictEqual(b.G.rec['1']['状態'], '確認待ち'); assert.strictEqual(b.G.rec['1'].wp_id, 77);
  assert.match(b.log.alerts[0], /下書きに戻しました/); assert.match(await b.buttons(), /承認して予約/);
});

// ---------- 最後の3つ（2026-12-24 追加。承認の返事が途切れたときの字） ----------
// 本物の wp()（index.html のもの）を、偽の線（fetch）で fakeEnv の事務所サイトにつなぐ。kata(やり方, 道, 中身) が [入るか, 返事] を返すと、そのとおりに失敗する
// （返事：0＝無い〔途切れた・つながらない・時間切れ〕、200＝途中で切れる、ほかの数字＝その番号）。何も返さなければ、ふつうに返る
const HONMONO_WP = require('node:fs').readFileSync(__dirname + '/index.html', 'utf8').match(/async function wp\([\s\S]*?\n\}\n/)[0];
function sen(kata) {
  const saki = global.wp;
  const kaesu = (status, j) => ({ status, ok: status >= 200 && status < 300, json: async () => { if (!j) throw new SyntaxError('Unexpected end of JSON input'); return j; } });
  const fetch = async (path, o) => {
    const json = o.body ? JSON.parse(o.body) : undefined;
    const [ireru, henji] = kata(o.method, path, json) || [true, null];
    const j = ireru ? await saki(path, o.method === 'GET' ? {} : { method: o.method, json }) : null;
    if (henji === null) return kaesu(200, j);
    if (henji === 0) throw new TypeError('Load failed');
    return kaesu(henji, henji >= 400 && henji < 500 ? { message: 'だめな理由' } : null);
  };
  global.wp = new Function('fetch', 'keyGet', 'WP', HONMONO_WP + 'return wp;')(fetch, () => 'k', '');
}

test('承認の返事①：お知らせも、入ったかどうかが分からない失敗（返事が無い・つながらない・5xx・途中で切れた）は、確かめられなかったことと押し直しを伝え、番号の無い記録から押し直しても同じ投稿1本', async () => {
  for (const [ireru, henji, wake] of [[true, 0, 'Load failed'], [false, 0, 'Load failed'], [true, 502, '事務所サイト 502'], [false, 503, '事務所サイト 503'], [true, 200, '返事が途中で切れました']]) {
    const { d, log, st } = fakeEnv(); const okuri = [[ireru, henji]]; sen((m, path, json) => (json ? okuri.shift() : null));
    await n.newsApprove('1', d);
    assert.deepStrictEqual(log.alerts, [`事務所サイトに予約が入ったかどうかを確かめられませんでした（${wake}）。電波の良いところで、ほかのボタンを押す前に、もう一度「承認して予約」を押してください（同じ投稿を直すだけで、2本にはなりません）。`]);
    assert.strictEqual(st['1']['状態'], '確認待ち'); assert.strictEqual(st['1'].wp_id, undefined); assert.strictEqual(log.creates, ireru ? 1 : 0);
    await n.newsApprove('1', d); // 記録に番号が無いまま、言われたとおりに押し直す
    assert.strictEqual(log.creates, 1); assert.deepStrictEqual(log.posts, ireru ? ['/wp/v2/posts', '/wp/v2/posts/77'] : ['/wp/v2/posts']);
    assert.strictEqual(st['1'].wp_id, 77); assert.strictEqual(st['1']['状態'], '公開予定'); assert.match(log.alerts[1], /に公開されます。$/);
  }
});

test('承認の返事②：お知らせも、はっきり断られたとき（鍵の誤り・4xx）と、送る前の失敗（記録の読み・投稿さがし）は、今までの字のまま', async () => {
  const KAGI = '事務所サイトのログイン名かアプリケーションパスワードが正しくないか、取り消されています（設定で入れ直してください）。', okuru = (m, path, json) => json, sagasu = (m) => m === 'GET';
  for (const [doko, henji, ji] of [[okuru, 400, '予約できませんでした：事務所サイト 400：だめな理由'], [okuru, 404, '予約できませんでした：事務所サイト 404：だめな理由'], [okuru, 401, KAGI], [okuru, 403, KAGI],
    [sagasu, 0, '予約できませんでした：Load failed'], [sagasu, 502, '予約できませんでした：事務所サイト 502'], [sagasu, 401, KAGI]]) {
    const { d, log, st } = fakeEnv(); sen((...a) => (doko(...a) ? [false, henji] : null));
    await n.newsApprove('1', d);
    assert.deepStrictEqual(log.alerts, [ji]); assert.strictEqual(log.creates, 0); assert.strictEqual(st['1']['状態'], '確認待ち');
  }
  for (const [err, ji] of [['Load failed', '予約できませんでした：Load failed'], ['KEY', 'GitHubの鍵が正しくないか、期限が切れています。']]) {
    const { d, log } = fakeEnv(); sen(() => null); global.ghGetRawJSON = async () => { throw new Error(err); };
    await n.newsApprove('1', d);
    assert.deepStrictEqual(log.alerts, [ji]); assert.strictEqual(log.creates, 0);
  }
});

// ---------- 仕上げ2（2026-12-24 追加。断ったときの字が約束する文を端末に残す・時刻を過ぎたお知らせに「取り消し」をすすめない） ----------
test('断られた文：お知らせも、アプリを閉じて開き直しても残り、直って届いたあとの欄に出る。送れたら、もう出ない', async () => {
  const a = await openNews({ '状態': '確認待ち' });
  a.G.lost = true; await a.fix('日付を最初に'); assert.match(a.log.alerts[0], /送れませんでした/); // 届いたのに、返事だけ途切れた
  await a.fix('日付を最初に。題も短く'); // 文を足して、もう一度
  assert.match(a.log.alerts[1], /先のご依頼をClaudeが直しています。.*文は残してあります/); assert.deepStrictEqual(Object.keys(a.hako), ['ki_newsfix_1']);
  const b = await openNews({ '状態': '確認待ち', '前の修正依頼': '日付を最初に' }, a.hako); // 直って届いてから、アプリを開き直した
  b.el('fix').onclick(); assert.strictEqual(b.el('fixtext').value, '日付を最初に。題も短く');
  await b.el('sendfix').onclick(); assert.strictEqual(b.G.rec['1']['修正依頼'], '日付を最初に。題も短く'); assert.deepStrictEqual(b.hako, {});
  const c = await openNews({ '状態': '確認待ち' }, b.hako); c.el('fix').onclick();
  assert.strictEqual(c.el('fixtext').value, '');
});

test('断りの字：公開の時刻を過ぎたお知らせでは、公開中のお知らせを消す「取り消し」をすすめない。時刻の前は、時刻になる前に押すことを伝える', async () => {
  for (const [toki, ji] of [['2020-01-06T10:00:00+09:00', 'もう公開の時刻を過ぎています。この依頼は送っていません。直すときは、「予約を取り消す」は押さずに（押すと、公開中のお知らせが見えなくなります）、Claudeにお知らせください。'],
    [YOYAKU['公開予定'], 'この依頼は送っていません。直すときは、公開の時刻になる前に、下の「予約を取り消す」を押してから、もう一度「直してほしい」を押してください（書いていただいた文は残してあります）。']]) {
    const t = await openNews({ '状態': '確認待ち' }); t.change({ ...YOYAKU, '公開予定': toki }); const before = t.rec();
    await t.fix('日付を最初に');
    assert.deepStrictEqual(t.log.alerts, [SUMI + ji]); assert.strictEqual(t.rec(), before); assert.deepStrictEqual(t.log.posts, []);
  }
  const u = await openNews({ '状態': '確認待ち' }); u.change({ '状態': '修正依頼', '修正依頼': '先の文', '公開予定': '2020-01-06T10:00:00+09:00' }); // 公開されていないお知らせは、時刻を過ぎていても今までの字
  await u.fix('日付を最初に'); assert.match(u.log.alerts[0], /先のご依頼をClaudeが直しています。.*文は残してあります/); assert.doesNotMatch(u.log.alerts[0], /時刻を過ぎています/);
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('ok   ' + name); }
    catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.message).split('\n').join('\n     ')); }
  }
  console.log(failed ? `${failed}件 失敗（全${tests.length}件）` : `${tests.length}件 OK`);
  process.exit(failed ? 1 : 0);
})();
