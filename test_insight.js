// index.html の「承認して公開」「事務所サイトで自分で直す」のテスト（2026-12-12）。
// 動かし方：node test_insight.js（GitHub・WordPress にはつながない。index.html の中のスクリプトを、偽の画面・偽の事務所サイトで動かす）
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const code = fs.readFileSync(__dirname + '/index.html', 'utf8').match(/<script>\n([\s\S]*?)<\/script>/)[1];
const tick = () => new Promise((r) => setTimeout(r, 1));

// index.html のスクリプトを読み込む（読み込んだときに動く所は、鍵がない「設定の画面」になるだけ）
function load() {
  const els = {};
  const el = () => ({ innerHTML: '', hidden: false, onclick: null, value: '', style: {}, disabled: false,
    addEventListener() {}, appendChild() {}, scrollIntoView() {}, focus() {}, querySelectorAll: () => [] });
  const ctx = {
    console, setTimeout, clearTimeout, URL, btoa, atob,
    document: { getElementById: (id) => (els[id] ||= el()), addEventListener() {}, createElement: () => el(), visibilityState: 'visible' },
    window: { addEventListener() {}, open: () => ({ location: {}, close() {} }) },
    navigator: {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { hash: '#/a/1', href: '' },
    fetch: async () => { throw new Error('テストでは fetch を使わない'); },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx;
}

const D = { 'No': 1, 'タイトル': '契約書の見直し｜社長が決めること', '本文': '<p>本文</p>', 'スラッグ': 'keiyaku-minaoshi', '分類ID': 3,
  '公開予定': '2099-01-05T12:00:00+09:00', '公開予定_gmt': '2099-01-05T03:00:00', '画像': { 'テーマ': 'x' } };

// 偽の事務所サイト（column の記事の一覧・作る・直す）
function fakeWP(seed = []) {
  const posts = seed.map((p) => ({ ...p })); const calls = []; let next = 77;
  const wp = async (path, o = {}) => {
    const method = o.method || 'GET'; calls.push(method + ' ' + path); await tick();
    if (method === 'GET' && path.startsWith('/wp/v2/column?')) {
      const slug = new URL('http://x' + path).searchParams.get('slug');
      return posts.filter((p) => p.slug === slug).map((p) => ({ id: p.id, featured_media: p.featured_media || 0 }));
    }
    const g = path.match(/^\/wp\/v2\/column\/(\d+)\?/); // 記事1件の今の状態
    if (method === 'GET' && g) { const p = posts.find((q) => q.id === Number(g[1])); if (!p) throw new Error('404'); return { status: p.status }; }
    if (method === 'POST' && path === '/wp/v2/column') {
      const p = { id: next++, ...o.json }; posts.push(p); return { ...p, link: 'https://kamon-law.com/column/' + p.id + '/' };
    }
    const m = path.match(/^\/wp\/v2\/column\/(\d+)$/);
    if (method === 'POST' && m) {
      const p = posts.find((q) => q.id === Number(m[1])); if (!p) throw new Error('事務所サイト 404');
      Object.assign(p, o.json); return { ...p, link: 'https://kamon-law.com/column/' + p.id + '/' };
    }
    throw new Error('想定外の呼び出し ' + method + ' ' + path);
  };
  return { wp, posts, calls };
}

// 偽の GitHub（記事の状態）・確認の窓・画像。failRecord 回だけ記録に失敗する
function setup(st, { failRecord = 0, seed = [] } = {}) {
  const ctx = load(); const W = fakeWP(seed); const alerts = []; let fails = failRecord, uploads = 0;
  ctx.wp = W.wp;
  ctx.loadState = async () => { await tick(); return JSON.parse(JSON.stringify(st)); };
  ctx.updateState = async (changes) => {
    await tick();
    if (fails > 0) { fails--; throw new Error('保存がぶつかりました。もう一度押してください'); }
    for (const [no, patch] of Object.entries(changes)) st[no] = { ...(st[no] || {}), ...patch };
    return st;
  };
  ctx.ghGetRawJSON = async () => { await tick(); return D; };
  ctx.uploadImage = async () => { uploads++; await tick(); return 900 + uploads; };
  ctx.confirm = () => true; ctx.alert = (m) => alerts.push(m); ctx.route = () => {};
  return { ctx, W, st, alerts, uploads: () => uploads };
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('承認：続けて2回押しても、事務所サイトの記事は1本', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } });
  await Promise.all([t.ctx.approve(1, D), t.ctx.approve(1, D)]);
  assert.strictEqual(t.W.posts.length, 1);
  assert.strictEqual(t.st['1'].wp_id, 77);
});

test('承認：記事を入れたあと記録に失敗し、押し直しても、同じ記事を直す（2本にならない）', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } }, { failRecord: 1 });
  await t.ctx.approve(1, D);
  await t.ctx.approve(1, D);
  assert.strictEqual(t.W.posts.length, 1);
  assert.strictEqual(t.st['1'].wp_id, 77);
  assert.strictEqual(t.st['1']['状態'], '公開予定');
  assert.ok(t.W.calls.includes('POST /wp/v2/column/77'));
});

test('承認：記録に失敗したら、事務所サイトには入ったことと、押し直してよいことを知らせる', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } }, { failRecord: 1 });
  await t.ctx.approve(1, D);
  assert.match(t.alerts[0], /事務所サイトには予約されましたが、アプリの記録を残せませんでした/);
  assert.match(t.alerts[0], /2本にはなりません/);
});

test('承認：押し直しのとき、画像も作り直さない（前に入れた画像を使う）', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } }, { failRecord: 1 });
  await t.ctx.approve(1, D);
  await t.ctx.approve(1, D);
  assert.strictEqual(t.uploads(), 1);
  assert.strictEqual(t.W.posts[0].featured_media, 901);
});

test('承認：同じスラッグでも、ほかの番号の記事（記録に wp_id がある）は使わず、新しく作る', async () => {
  const t = setup({ '1': { '状態': '確認待ち' }, '5': { '状態': '公開済み', wp_id: 40 } },
    { seed: [{ id: 40, slug: 'keiyaku-minaoshi', title: '前の記事', status: 'publish', featured_media: 500 }] });
  await t.ctx.approve(1, D);
  assert.strictEqual(t.W.posts.length, 2);
  assert.notStrictEqual(t.st['1'].wp_id, 40);
  assert.strictEqual(t.W.posts[0].title, '前の記事');
  assert.ok(!t.W.calls.includes('POST /wp/v2/column/40'));
});

test('承認：先生が事務所サイトで直した記事は、題と本文を変えずに予約だけする（今までどおり）', async () => {
  const t = setup({ '1': { '状態': '先生が修正中', wp_id: 77, featured_media: 901 } },
    { seed: [{ id: 77, slug: 'keiyaku-minaoshi', title: '先生が直した題', status: 'draft', featured_media: 901 }] });
  await t.ctx.approve(1, D);
  assert.strictEqual(t.W.posts.length, 1);
  assert.strictEqual(t.W.posts[0].title, '先生が直した題');
  assert.strictEqual(t.W.posts[0].status, 'future');
  assert.strictEqual(t.st['1']['状態'], '公開予定');
});

test('承認：確認の窓で「キャンセル」したあとも、もう一度押せる', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } });
  t.ctx.confirm = () => false;
  await t.ctx.approve(1, D);
  t.ctx.confirm = () => true;
  await t.ctx.approve(1, D);
  assert.strictEqual(t.W.posts.length, 1);
  assert.strictEqual(t.st['1']['状態'], '公開予定');
});

test('事務所サイトで直す：続けて2回押しても、下書きは1本', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } });
  await Promise.all([t.ctx.editInWP(1, D), t.ctx.editInWP(1, D)]);
  assert.strictEqual(t.W.posts.length, 1);
  assert.strictEqual(t.st['1']['状態'], '先生が修正中');
});

test('事務所サイトで直す：下書きを入れたあと記録に失敗し、押し直しても、同じ下書きを開く', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } }, { failRecord: 1 });
  await t.ctx.editInWP(1, D);
  await t.ctx.editInWP(1, D);
  assert.strictEqual(t.W.posts.length, 1);
  assert.strictEqual(t.st['1'].wp_id, 77);
  assert.strictEqual(t.uploads(), 1);
  assert.match(t.alerts[0], /下書きは入りましたが、アプリの記録を残せませんでした/);
});

test('修正依頼：「送る」を続けて2回押しても、依頼は1回（2026-12-13）', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } });
  let n = 0; const save = t.ctx.updateState;
  t.ctx.updateState = async (c, m) => { n++; return save(c, m); };
  t.ctx.openFix(1, t.st['1']);
  t.ctx.document.getElementById('fixtext').value = '題を短く';
  const send = t.ctx.document.getElementById('sendfix').onclick;
  await Promise.all([send(), send()]);
  assert.strictEqual(n, 1);
  assert.strictEqual(t.st['1']['状態'], '修正依頼');
});

test('修正依頼：送れなかったときは、もう一度押せる', async () => {
  const t = setup({ '1': { '状態': '確認待ち' } }, { failRecord: 1 });
  t.ctx.openFix(1, t.st['1']);
  t.ctx.document.getElementById('fixtext').value = '結論を先に';
  const send = t.ctx.document.getElementById('sendfix').onclick;
  await send(); await send();
  assert.strictEqual(t.st['1']['状態'], '修正依頼');
  assert.match(t.alerts[0], /送れませんでした/);
});

// ---------- 古い画面からの押し（2026-12-24 追加。もう1台で承認したあとの「直してほしい」などで、承認済みの記録を書き替えない） ----------
// 本物の updateState・loadState・画面の作り直しを、偽の GitHub（記録の版つき。版が違えば CONFLICT）で動かす。
// 画面は no.1 を開いたところから始まる。change(記録) で、もう1台が書いたことにする
async function openArticle(rec, { seed = [], d = D, keys = null } = {}) { // keys：前の画面の端末の中の保存（アプリを閉じて開き直した形）
  const ctx = load(); const W = fakeWP(seed); const alerts = [], wins = []; const G = { rec, ver: 1, puts: 0, beforePut: null, lost: false, err: '', d };
  const copy = (x) => JSON.parse(JSON.stringify(x)); keys ||= { ki_token: 'k', ki_wp: 'k', ki_wpuser: 'k' };
  const change = (patch) => { G.rec = { ...G.rec, '1': { ...G.rec['1'], ...patch } }; G.ver++; };
  ctx.localStorage = { getItem: (k) => keys[k] || null, setItem: (k, v) => { keys[k] = String(v); }, removeItem: (k) => { delete keys[k]; } };
  ctx.setTimeout = (fn) => setTimeout(fn, 0); // ぶつかったときの待ち（0.8秒）を短く
  ctx.honmonoWp = ctx.wp; ctx.wp = W.wp;
  ctx.ghGetRawJSON = async (p) => { await tick(); if (G.err) throw new Error(G.err); return copy(p === '記事の状態.json' ? G.rec : G.d); };
  ctx.ghGetJSON = async () => { await tick(); return { data: copy(G.rec), sha: G.ver }; };
  ctx.ghPutJSON = async (p, data, sha) => {
    await tick();
    if (G.beforePut) { const f = G.beforePut; G.beforePut = null; f(); }
    if (sha !== G.ver) throw new Error('CONFLICT');
    G.rec = copy(data); G.ver++; G.puts++;
    if (G.lost) { G.lost = false; throw new Error('Load failed'); } // 書けたのに、返事だけ途切れた
  };
  ctx.drawImage = async () => ({}); ctx.uploadImage = async () => { W.calls.push('POST /wp/v2/media'); await tick(); return 901; };
  ctx.window.open = () => { const w = { location: {}, closed: false, close() { w.closed = true; } }; wins.push(w); return w; };
  ctx.confirm = () => true; ctx.alert = (m) => alerts.push(m);
  const el = (id) => ctx.document.getElementById(id);
  const buttons = async () => { for (let i = 0; i < 20; i++) await tick(); return el('actions').hidden ? '' : el('actions').innerHTML; };
  await buttons();
  const writes = () => W.calls.filter((c) => !c.startsWith('GET ')).length;
  const fix = async (text) => { el('fix').onclick(); if (text !== undefined) el('fixtext').value = text; await el('sendfix').onclick(); };
  return { ctx, W, G, alerts, wins, keys, change, el, buttons, writes, fix, rec: () => JSON.stringify(G.rec) };
}
const SUMI = 'この記事はすでに処理されています。';
const MODORI = '公開予定はもう取り消されていて、下書きに戻っています。';
const SHONIN = { '状態': '公開予定', wp_id: 77, '承認日時': '2099/1/4 18:00:00', '公開予定': '2099-01-05T12:00:00+09:00' }; // もう1台で承認した記録
const YOYAKU = { id: 77, slug: D['スラッグ'], title: D['タイトル'], status: 'future', featured_media: 901 };
const IRECHIGAI = '入れ違いで事務所サイトの記事が下書きに戻り、予定どおりに公開されないことがあります。下の「公開予定を取り消す」を押してから、もう一度「承認して公開」を押してください。';
const IREKOUKAI = '入れ違いで事務所サイトの記事が下書きに戻っていることがあります。事務所サイトの編集画面で、公開されたままかをご確認ください。';

test('古い画面：承認済みになった記事に「直してほしい」を送っても、記録は変わらず、断って今の状態の画面にする', async () => {
  for (const mae of ['確認待ち', '先生が修正中']) {
    const t = await openArticle({ '1': { '状態': mae, wp_id: 77 } }, { seed: [YOYAKU] });
    t.change(SHONIN); const before = t.rec();
    await t.fix('題を短く');
    assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 0);
    assert.strictEqual(t.alerts.length, 1); assert.ok(t.alerts[0].startsWith(SUMI), t.alerts[0]);
    const b = await t.buttons();
    assert.match(b, /公開予定を取り消す/); assert.doesNotMatch(b, /直してほしい/);
  }
});

test('古い画面：断られた「直してほしい」の文は残り、公開予定を取り消してから、もう一度送れる', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } }, { seed: [YOYAKU] });
  t.change(SHONIN);
  await t.fix('題を短く');
  assert.match(t.alerts[0], /文は残してあります/);
  await t.buttons();
  await t.el('cancel').onclick(); await t.buttons();
  assert.strictEqual(t.W.posts[0].status, 'draft');
  t.el('fixtext').value = ''; t.el('fix').onclick();
  assert.strictEqual(t.el('fixtext').value, '題を短く');
  await t.el('sendfix').onclick();
  assert.strictEqual(t.G.rec['1']['状態'], '修正依頼'); assert.strictEqual(t.G.rec['1']['修正依頼'], '題を短く');
  t.el('fixtext').value = ''; t.ctx.openFix(1, {});
  assert.strictEqual(t.el('fixtext').value, ''); // 送れたあとは残さない
});

test('古い画面：承認済み・修正依頼になった記事の「自分で直す」は、事務所サイトに1回も書かず、開いた窓を閉じて断る', async () => {
  for (const now of [SHONIN, { '状態': '公開済み', wp_id: SHONIN.wp_id }, { '状態': '修正依頼', '修正依頼': '題を短く' }]) {
    const t = await openArticle({ '1': { '状態': '確認待ち' } }, { seed: now.wp_id ? [YOYAKU] : [] });
    t.change(now); const before = t.rec();
    await t.el('self').onclick();
    assert.strictEqual(t.writes(), 0);
    assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 0);
    assert.strictEqual(t.wins.length, 1); assert.strictEqual(t.wins[0].closed, true); assert.strictEqual(t.wins[0].location.href, undefined);
    assert.deepStrictEqual(t.alerts, [SUMI]);
    const b = await t.buttons();
    assert.strictEqual(/公開予定を取り消す/.test(b), now === SHONIN); assert.doesNotMatch(b, /自分で直す/);
  }
});

test('古い画面：取り消したあと・別の番号に替わったあと・公開済みの「取り消し」は、事務所サイトに書かずに断る', async () => {
  for (const now of [{ '状態': '先生が修正中' }, { '状態': '先生が修正中', wp_id: 99 }, { '状態': '修正依頼' }, { '状態': '公開済み' }, { wp_id: 99 }]) {
    const t = await openArticle({ '1': { ...SHONIN } }, { seed: [YOYAKU, { ...YOYAKU, id: 99 }] });
    t.change(now); const before = t.rec();
    await t.el('cancel').onclick();
    assert.strictEqual(t.writes(), 0, JSON.stringify(now));
    assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 0);
    assert.deepStrictEqual(t.alerts, [SUMI + (now['状態'] === '先生が修正中' && !now.wp_id ? MODORI : '')]);
    assert.strictEqual(/公開予定を取り消す/.test(await t.buttons()), !now['状態']);
  }
});

test('ぶつかり：「直してほしい」を読んでから書くまでに承認されたら、読み直して断る', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } }, { seed: [YOYAKU] });
  let after; t.G.beforePut = () => { t.change(SHONIN); after = t.rec(); };
  await t.fix('題を短く');
  assert.strictEqual(t.rec(), after); assert.strictEqual(t.G.puts, 0);
  assert.ok(t.alerts[0].startsWith(SUMI), t.alerts[0]);
});

test('ぶつかり：「自分で直す」の途中で承認されたら、記録を変えず、窓を閉じて断る', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち', wp_id: 77, featured_media: 901 } }, { seed: [YOYAKU] });
  let after; t.G.beforePut = () => { t.change(SHONIN); after = t.rec(); };
  await t.el('self').onclick();
  assert.strictEqual(t.rec(), after); assert.strictEqual(t.G.puts, 0);
  assert.strictEqual(t.wins[0].closed, true); assert.strictEqual(t.wins[0].location.href, undefined);
  assert.deepStrictEqual(t.alerts, [SUMI + IRECHIGAI]);
});

test('ぶつかり：「取り消し」の途中で、もう1台が修正依頼まで進めていたら、その記録を変えない', async () => {
  const t = await openArticle({ '1': { ...SHONIN } }, { seed: [YOYAKU] });
  let after; t.G.beforePut = () => { t.change({ '状態': '修正依頼', '修正依頼': '結論を先に' }); after = t.rec(); };
  await t.el('cancel').onclick();
  assert.strictEqual(t.rec(), after); assert.strictEqual(t.G.puts, 0);
  assert.deepStrictEqual(t.alerts, [SUMI]);
});

test('ぶつかり：「取り消し」の途中で「公開済み」と記録されても、下書きに戻したとおりに記録する', async () => {
  const t = await openArticle({ '1': { ...SHONIN } }, { seed: [YOYAKU] });
  t.G.beforePut = () => t.change({ '状態': '公開済み' });
  await t.el('cancel').onclick();
  assert.strictEqual(t.W.posts[0].status, 'draft'); assert.strictEqual(t.G.rec['1']['状態'], '先生が修正中');
});

test('返事だけ途切れて、もう一度「送る」：前の依頼が届いていれば、断らずに終わり、済んだ文を残さない', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } });
  t.G.lost = true; await t.fix('題を短く');
  assert.match(t.alerts[0], /送れませんでした/); const before = t.rec();
  await t.el('sendfix').onclick();
  assert.match(t.alerts[1], /^修正をお願いしました/); assert.strictEqual(t.ctx.location.hash, '#/');
  assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 1);
  t.change({ '状態': '確認待ち' }); t.el('fixtext').value = ''; t.ctx.openFix(1, {});
  assert.strictEqual(t.el('fixtext').value, ''); // 直って届いたあと、済んだ依頼を欄に出さない
});

test('断りの字：「直してほしい」は、送っていないことと、次に押すボタンを、今の状態に合わせて伝える', async () => {
  for (const [now, ji, nai] of [
    [SHONIN, /この依頼は送っていません。.*「公開予定を取り消す」を押してから、もう一度「直してほしい」.*文は残してあります/, /先のご依頼/],
    [{ '状態': '修正依頼', '修正依頼': '先の文' }, /先のご依頼をClaudeが直しています。この依頼は送っていません。.*文は残してあります/, /取り消す/],
    [{ '状態': '公開済み', wp_id: SHONIN.wp_id }, /この依頼は送っていません。$/, /残してあります/],
  ]) {
    const t = await openArticle({ '1': { '状態': '確認待ち' } }, { seed: now.wp_id ? [YOYAKU] : [] });
    t.change(now); const before = t.rec();
    await t.fix('あとの文');
    assert.strictEqual(t.rec(), before); assert.strictEqual(t.alerts.length, 1);
    assert.ok(t.alerts[0].startsWith(SUMI), t.alerts[0]); assert.match(t.alerts[0], ji); assert.doesNotMatch(t.alerts[0], nai);
  }
});

test('返事だけ途切れて、もう一度「取り消し」：事務所サイトに書かず、もう下書きに戻っていることを伝える', async () => {
  const t = await openArticle({ '1': { ...SHONIN } }, { seed: [YOYAKU] });
  t.G.lost = true; await t.el('cancel').onclick(); await t.buttons();
  assert.strictEqual(t.alerts[0], '取り消せませんでした：Load failed'); const before = t.rec(), n = t.writes();
  await t.el('cancel').onclick();
  assert.strictEqual(t.writes(), n); assert.strictEqual(t.rec(), before); assert.strictEqual(t.W.posts[0].status, 'draft');
  assert.strictEqual(t.alerts[1], SUMI + MODORI); assert.match(await t.buttons(), /承認して公開/);
});

test('「取り消し」で今の記録を読めないとき：事務所サイトに書かず、予約をまだ取り消していないことを伝える', async () => {
  for (const [err, ji] of [['KEY', /GitHubの鍵が正しくないか、期限が切れています。/], ['Load failed', /今の記録を読めませんでした（Load failed）。/]]) {
    const t = await openArticle({ '1': { ...SHONIN } }, { seed: [YOYAKU] });
    t.G.err = err; await t.el('cancel').onclick();
    assert.strictEqual(t.writes(), 0); assert.strictEqual(t.W.posts[0].status, 'future'); assert.strictEqual(t.G.puts, 0);
    assert.match(t.alerts[0], ji); assert.match(t.alerts[0], /公開の予約はまだ取り消していません。.*下書きに戻してください。$/);
  }
});

test('ふつうの使い方：確認待ち・先生が修正中 からの依頼と「自分で直す」、公開予定の取り消しは、今までどおり', async () => {
  for (const mae of ['確認待ち', '先生が修正中']) {
    const a = await openArticle({ '1': { '状態': mae }, '2': { '状態': '公開済み' } });
    await a.fix('題を短く');
    assert.strictEqual(a.G.rec['1']['状態'], '修正依頼'); assert.strictEqual(a.G.rec['1']['修正依頼'], '題を短く');
    assert.deepStrictEqual(a.G.rec['2'], { '状態': '公開済み' });
    assert.match(a.alerts[0], /修正をお願いしました/); assert.strictEqual(a.ctx.location.hash, '#/');
    const b = await openArticle({ '1': { '状態': mae } });
    await b.el('self').onclick();
    assert.strictEqual(b.G.rec['1']['状態'], '先生が修正中'); assert.strictEqual(b.G.rec['1'].wp_id, 77);
    assert.strictEqual(b.wins[0].closed, false); assert.match(b.wins[0].location.href, /post=\d+&action=edit/);
    assert.deepStrictEqual(b.alerts, []);
  }
  const c = await openArticle({ '1': { ...SHONIN } }, { seed: [YOYAKU] });
  await c.el('cancel').onclick();
  assert.deepStrictEqual(c.W.calls, ['POST /wp/v2/column/77']);
  assert.strictEqual(c.W.posts[0].status, 'draft'); assert.strictEqual(c.G.rec['1']['状態'], '先生が修正中');
  assert.deepStrictEqual(c.alerts, ['下書きに戻しました。']);
  assert.match(await c.buttons(), /承認して公開/);
});

test('ふつうの使い方：クラウドが別の記事を書いてぶつかっただけなら、読み直して両方を残す', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } });
  t.G.beforePut = () => { t.G.rec = { ...t.G.rec, '2': { '状態': '確認待ち' } }; t.G.ver++; };
  await t.fix('題を短く');
  assert.strictEqual(t.G.rec['1']['状態'], '修正依頼'); assert.deepStrictEqual(t.G.rec['2'], { '状態': '確認待ち' });
});

// ---------- 広げた直し：「自分で直す」（2026-12-24 追加。直す前の古い文の下書きを開かない・予約のまま直させない） ----------
const D2 = { ...D, 'タイトル': '直ったあとの題', '本文': '<p>直ったあとの本文</p>' }; // Claude が直した、公開用の新しい文
const FURUI = 'この記事は、画面を開いたあとに新しくなっています。最新の内容を表示し直しますので、もう一度ご確認ください。'; // 承認と同じ字
const FURUI_KIJI = { ...YOYAKU, title: '直す前の題', content: '<p>直す前の本文</p>' };
const KAKUNIN = ({ title, content }) => ({ title, content });
const ATARASHII = { title: D2['タイトル'], content: D2['本文'] };
// Claude が直して「確認待ち」で戻したことにし、記事の画面を開き直す
async function naotta(t) {
  t.G.d = D2; t.change({ '状態': '確認待ち' });
  t.ctx.location.hash = '#/a/1'; t.ctx.route(); await t.ctx.loadState(true); t.ctx.route(); await t.buttons();
}

for (const [ban, hajime] of [['①', '公開予定'], ['②', '先生が修正中']]) test(`自分で直す${ban}：${hajime === '公開予定' ? '公開予定を取り消し' : hajime} → 直してほしい → 直って届いたあとは、下書きが新しい題と本文になり、承認でその文（先生の直しがあればそれ）が予約される`, async () => {
  for (const sensei of [false, true]) {
    const t = await openArticle({ '1': { ...SHONIN, '状態': hajime, featured_media: 901 } }, { seed: [{ ...FURUI_KIJI, status: hajime === '公開予定' ? 'future' : 'draft' }] });
    if (hajime === '公開予定') { await t.el('cancel').onclick(); await t.buttons(); }
    await t.fix('題を短く'); assert.strictEqual(t.G.rec['1']['状態'], '修正依頼'); assert.strictEqual(t.G.rec['1'].wp_id, 77);
    await naotta(t);
    await t.el('self').onclick();
    assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, 'draft');
    assert.deepStrictEqual(KAKUNIN(t.W.posts[0]), ATARASHII); assert.strictEqual(t.W.posts[0].featured_media, 901);
    assert.strictEqual(t.G.rec['1']['状態'], '先生が修正中'); assert.match(t.wins[0].location.href, /post=77&action=edit/);
    if (sensei) t.W.posts[0].title = '先生が直した題';
    await t.buttons(); await t.el('ok').onclick();
    assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, 'future');
    assert.deepStrictEqual(KAKUNIN(t.W.posts[0]), sensei ? { ...ATARASHII, title: '先生が直した題' } : ATARASHII);
    assert.strictEqual(t.G.rec['1']['状態'], '公開予定');
  }
});

test('自分で直す③：先生が修正中 でもう一度押しても、事務所サイトの中身に1回も書かない', async () => {
  const t = await openArticle({ '1': { '状態': '先生が修正中', wp_id: 77, featured_media: 901 } }, { seed: [{ ...YOYAKU, status: 'draft', title: '先生が直した題', content: '<p>先生の本文</p>' }] });
  await t.el('self').onclick(); await t.buttons(); await t.el('self').onclick();
  assert.deepStrictEqual(t.W.calls, []); assert.strictEqual(t.W.posts[0].title, '先生が直した題'); assert.strictEqual(t.W.posts[0].content, '<p>先生の本文</p>');
  assert.strictEqual(t.wins.length, 2); assert.match(t.wins[1].location.href, /post=77&action=edit/); assert.deepStrictEqual(t.alerts, []);
});

test('自分で直す④：画面の文が古いときは、承認と同じ字で知らせて作り直し、事務所サイトに1回も触らない', async () => {
  for (const [rec, seed] of [[{ '状態': '確認待ち' }, []], [{ '状態': '確認待ち', wp_id: 77 }, [FURUI_KIJI]], [{ '状態': '先生が修正中', wp_id: 77 }, [FURUI_KIJI]]])
    for (const atarashii of [D2, { ...D, 'タイトル': '題だけ新しい' }, { ...D, '本文': '<p>本文だけ新しい</p>' }]) {
      const t = await openArticle({ '1': rec }, { seed }); const before = t.rec();
      t.G.d = atarashii; await t.el('self').onclick();
      assert.deepStrictEqual(t.alerts, [FURUI]); assert.deepStrictEqual(t.W.calls, []); assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 0);
      assert.strictEqual(t.wins[0].closed, true); assert.strictEqual(t.wins[0].location.href, undefined);
      await t.buttons(); assert.ok(t.el('view').innerHTML.includes(`<h1>${atarashii['タイトル']}</h1>`)); // 新しい文の画面になっている
      await t.el('self').onclick(); assert.strictEqual(t.W.posts.length, 1);
      if (rec['状態'] === '確認待ち') { assert.strictEqual(t.W.posts[0].title, atarashii['タイトル']); assert.strictEqual(t.W.posts[0].content, atarashii['本文']); }
    }
});

test('自分で直す④：もう処理された記事なら、文が新しくても「すでに処理されています」のほうを出す', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } }, { seed: [YOYAKU] });
  t.G.d = D2; t.change(SHONIN); await t.el('self').onclick();
  assert.deepStrictEqual(t.alerts, [SUMI]); assert.deepStrictEqual(t.W.calls, []); assert.match(await t.buttons(), /公開予定を取り消す/);
});

test('自分で直す④：公開用の文だけ読めなかったときは、承認と同じく、そのまま進む', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } });
  const yomu = t.ctx.ghGetRawJSON; let n = 0;
  t.ctx.ghGetRawJSON = async (p) => { if (p !== '記事の状態.json' && n++ === 0) throw new Error('Load failed'); return yomu(p); };
  await t.el('self').onclick();
  assert.ok(n > 0); assert.deepStrictEqual(t.alerts, []); assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.G.rec['1']['状態'], '先生が修正中');
});

test('自分で直す⑤：承認で予約は入り記録だけ失敗したあとは、その記事を下書きに戻して開き、2本めを作らない', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } });
  t.G.beforePut = () => { throw new Error('Load failed'); };
  await t.el('ok').onclick(); await t.buttons();
  assert.strictEqual(t.W.posts[0].status, 'future'); assert.strictEqual(t.G.rec['1'].wp_id, undefined);
  t.W.posts[0].title = '直す前の題';
  await t.el('self').onclick();
  assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, 'draft'); assert.strictEqual(t.W.posts[0].title, D['タイトル']);
  assert.strictEqual(t.G.rec['1']['状態'], '先生が修正中'); assert.strictEqual(t.G.rec['1'].wp_id, 77);
  assert.strictEqual(t.wins[0].closed, false); assert.match(t.wins[0].location.href, /post=77&action=edit/);
});

test('自分で直す⑤：下書きに入れ直したあと記録に失敗したら、下書きは入ったことを知らせ、押し直しても1本', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち', wp_id: 77, featured_media: 901 } }, { seed: [FURUI_KIJI] });
  t.G.beforePut = () => { throw new Error('Load failed'); };
  await t.el('self').onclick(); await t.buttons();
  assert.match(t.alerts[0], /下書きは入りましたが、アプリの記録を残せませんでした（Load failed）.*2本にはなりません/); assert.strictEqual(t.wins[0].closed, true);
  await t.el('self').onclick();
  assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, 'draft'); assert.strictEqual(t.W.posts[0].title, D['タイトル']);
  assert.strictEqual(t.G.rec['1']['状態'], '先生が修正中'); assert.strictEqual(t.wins[1].closed, false);
});

test('自分で直す⑥：その記事がもう公開中なら、何も書かずに断り、次にすることを伝える', async () => {
  const mae = { ...D, '公開予定': '2020-01-06T12:00:00+09:00', '公開予定_gmt': '2020-01-06T03:00:00' };
  for (const rec of [{ '状態': '確認待ち' }, { '状態': '確認待ち', wp_id: 77 }])
    for (const [d, ji, nai] of [[mae, /先に「承認して公開」を押して、アプリの記録をそろえてから、.*編集画面で直してください（承認すると、記事の文はこの画面の文に置きかわります。編集画面でもう直してあるときは、承認の前に、直した文を写しておいてください）。$/, /見えなくなります/], [D, /編集画面で直し、「承認して公開」は押さずに、Claudeにお知らせください（押すと、直した文はこの画面の文に置きかわり、公開予定の時刻の前なら、時刻まで記事が見えなくなります）。$/, /先に/]]) {
      const t = await openArticle({ '1': rec }, { seed: [{ ...FURUI_KIJI, status: 'publish', featured_media: 0 }], d }); const before = t.rec();
      await t.el('self').onclick();
      assert.strictEqual(t.writes(), 0); assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 0);
      assert.strictEqual(t.W.posts[0].status, 'publish'); assert.strictEqual(t.W.posts[0].title, '直す前の題');
      assert.strictEqual(t.alerts.length, 1); assert.match(t.alerts[0], /^この記事は、事務所サイトでもう公開されています。何も変えていません。/); assert.match(t.alerts[0], ji); assert.doesNotMatch(t.alerts[0], nai);
      assert.strictEqual(t.wins[0].closed, true); assert.strictEqual(t.wins[0].location.href, undefined); assert.match(await t.buttons(), /承認して公開/);
    }
});

test('自分で直す⑦：初めて（記事が無い）のときは、今までどおり下書きを1本作る', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } });
  await t.el('self').onclick();
  assert.deepStrictEqual(t.W.calls.filter((c) => !c.includes('media/') && !c.startsWith('GET ')), ['POST /wp/v2/media', 'POST /wp/v2/column']);
  assert.strictEqual(t.W.calls.filter((c) => c.startsWith('GET ')).length, 1); // 同じスラッグを探す1回だけ
  assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, 'draft'); assert.strictEqual(t.W.posts[0].title, D['タイトル']);
  assert.strictEqual(t.G.rec['1'].wp_id, 77); assert.deepStrictEqual(t.alerts, []);
});

test('ぶつかり：「自分で直す」で下書きに入れ直しているあいだに、もう1台が進めていたら、今の状態に合う字で伝える', async () => {
  for (const [now, ji] of [[{ ...SHONIN, '状態': '公開済み' }, SUMI + IREKOUKAI], [{ '状態': '修正依頼', '修正依頼': '結論を先に' }, SUMI]]) {
    const t = await openArticle({ '1': { '状態': '確認待ち', wp_id: 77, featured_media: 901 } }, { seed: [YOYAKU] });
    let after; t.G.beforePut = () => { t.change(now); after = t.rec(); };
    await t.el('self').onclick();
    assert.strictEqual(t.rec(), after); assert.strictEqual(t.wins[0].closed, true); assert.deepStrictEqual(t.alerts, [ji]);
  }
});

test('承認：記録だけ残せなかったときの字に、ほかのボタンを押す前にもう一度承認を、と入る', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } });
  t.G.beforePut = () => { throw new Error('Load failed'); };
  await t.el('ok').onclick();
  assert.match(t.alerts[0], /残せませんでした（Load failed）。電波の良いところで、ほかのボタンを押す前に、もう一度「承認して公開」を押してください（同じ記事を直すだけで、2本にはなりません）。$/);
});

// ---------- 仕上げ（2026-12-24 追加。先生が編集画面で直した文を、押し直しで消さない・置きかわるときは先に伝える） ----------
const TADASHITA = { title: '先生が直した題', content: '<p>先生が直した本文</p>' };
const OKIKAE = /前に編集画面で直した文があれば、この画面の文に置きかわります。/;
const kakunin = (t) => { const m = []; t.ctx.confirm = (x) => { m.push(x); return true; }; return m; };
const kirokuNG = (t) => { t.G.beforePut = () => { throw new Error('Load failed'); }; };

test('自分で直す⑧：記録だけ失敗したあと、先生が編集画面で直してから押し直しても、直した文は消えず、承認でその文が予約される', async () => {
  for (const [rec, seed] of [[{ '状態': '確認待ち' }, []], [{ '状態': '確認待ち', wp_id: 77 }, [FURUI_KIJI]]]) {
    const t = await openArticle({ '1': rec }, { seed }); const m = kakunin(t);
    kirokuNG(t); await t.el('self').onclick(); await t.buttons();
    assert.match(t.alerts[0], /編集画面で直す前に、.*もう一度「事務所サイトで自分で直す」を押してください（同じ下書きを開くだけで、2本にはなりません）。.*置きかわることがあります。$/);
    Object.assign(t.W.posts[0], TADASHITA); const n = t.writes();
    kirokuNG(t); await t.el('self').onclick(); await t.buttons(); // もう一度失敗しても、同じ字で伝える
    assert.strictEqual(t.alerts[1], t.alerts[0]);
    await t.el('self').onclick(); await t.buttons();
    assert.strictEqual(t.writes(), n); assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].title, TADASHITA.title); assert.strictEqual(t.W.posts[0].content, TADASHITA.content);
    assert.strictEqual(t.G.rec['1']['状態'], '先生が修正中'); assert.strictEqual(t.G.rec['1'].wp_id, 77); assert.strictEqual(t.G.rec['1'].featured_media, t.W.posts[0].featured_media);
    assert.match(t.wins[2].location.href, /post=77&action=edit/);
    assert.match(m[0], OKIKAE); assert.doesNotMatch(m[1], OKIKAE); assert.doesNotMatch(m[2], OKIKAE); // 置きかわらない押し直しでは、置きかわるとは言わない
    await t.el('ok').onclick();
    assert.strictEqual(t.W.posts[0].status, 'future'); assert.strictEqual(t.W.posts[0].title, TADASHITA.title); assert.strictEqual(t.W.posts[0].content, TADASHITA.content);
  }
});

test('自分で直す⑧：記録だけ失敗したあとでも、文が新しくなったとき・下書きでなくなったときは、入れ直す（古い文や予約のまま開かない）', async () => {
  for (const kawari of ['文', '予約', '済んだあと']) {
    const t = await openArticle({ '1': { '状態': '確認待ち' } });
    kirokuNG(t); await t.el('self').onclick(); await t.buttons();
    if (kawari === '文') await naotta(t);
    if (kawari === '予約') { t.W.posts[0].status = 'future'; await t.el('self').onclick(); await t.buttons(); } // 1回めは止めて伝える（⑫）
    if (kawari === '済んだあと') { await t.el('self').onclick(); await t.buttons(); t.change({ '状態': '確認待ち' }); await t.ctx.loadState(true); t.ctx.route(); await t.buttons(); }
    t.W.posts[0].title = '前の題';
    await t.el('self').onclick();
    assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, 'draft', kawari);
    assert.strictEqual(t.W.posts[0].title, kawari === '文' ? D2['タイトル'] : D['タイトル'], kawari); assert.strictEqual(t.G.rec['1']['状態'], '先生が修正中');
  }
});

test('自分で直す⑨：確認の窓は、確認待ち のときだけ「直した文が置きかわる」と伝え、やめれば何も書かない', async () => {
  for (const s of ['確認待ち', '先生が修正中']) {
    const t = await openArticle({ '1': { '状態': s, wp_id: 77, featured_media: 901 } }, { seed: [{ ...YOYAKU, status: 'draft', ...TADASHITA }] });
    const m = []; t.ctx.confirm = (x) => { m.push(x); return false; }; const before = t.rec();
    await t.el('self').onclick();
    assert.strictEqual(OKIKAE.test(m[0]), s === '確認待ち'); assert.match(m[0], /下書きを入れて、編集画面を開きます。/); assert.match(m[0], /直したあと、このアプリに戻って「承認して公開」を押してください。$/);
    assert.deepStrictEqual(t.W.calls, []); assert.strictEqual(t.rec(), before); assert.strictEqual(t.wins.length, 0); assert.strictEqual(t.W.posts[0].title, TADASHITA.title);
  }
});

test('自分で直す⑩：記事が消されているときは、何も書かず、次にすることを伝える', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち', wp_id: 77 } }); const before = t.rec();
  await t.el('self').onclick();
  assert.match(t.alerts[0], /見つかりません（消されているかもしれません）。何も変えていません。Claudeにお知らせください。$/);
  assert.strictEqual(t.writes(), 0); assert.strictEqual(t.rec(), before); assert.strictEqual(t.wins[0].closed, true);
});

test('自分で直す⑪：断られたとき・失敗したときも、「直してほしい」の書きかけの文は残る', async () => {
  for (const [name, f] of [['文が新しい', (t) => { t.G.d = D2; }], ['処理済み', (t) => t.change(SHONIN)], ['公開中', (t) => { t.W.posts[0].status = 'publish'; }], ['読めない', (t) => { t.G.err = 'Load failed'; }]]) {
    const t = await openArticle({ '1': { '状態': '確認待ち', wp_id: 77 } }, { seed: [YOYAKU] });
    t.el('fix').onclick(); t.el('fixtext').value = '長い書きかけ'; f(t);
    await t.el('self').onclick(); t.G.err = '';
    t.el('fixtext').value = ''; t.ctx.openFix(1, {}); // 画面は作り直されて、欄は空になっている
    assert.strictEqual(t.el('fixtext').value, '長い書きかけ', name);
  }
});

// ---------- 最後の3つ（2026-12-24 追加。承認の返事が途切れたときの字・もう1台で直している記事への依頼の確かめ） ----------
// 本物の wp() を、偽の線（fetch）で上の事務所サイトの作り物につなぐ。kata(やり方, 道, 中身) が [入るか, 返事] を返すと、そのとおりに失敗する
// （返事：0＝無い〔途切れた・つながらない・時間切れ〕、200＝途中で切れる、ほかの数字＝その番号）。何も返さなければ、ふつうに返る
function sen(t, kata) {
  t.ctx.wp = t.ctx.honmonoWp;
  t.ctx.fetch = async (url, o) => {
    const path = url.replace('https://kamon-law.com/wp-json', ''), json = o.headers['Content-Type'] === 'application/json' ? JSON.parse(o.body) : undefined;
    const kaesu = (status, j) => ({ status, ok: status >= 200 && status < 300, json: async () => { if (!j) throw new SyntaxError('Unexpected end of JSON input'); return j; } });
    const [ireru, henji] = kata(o.method, path, json) || [true, null];
    const j = ireru ? await t.W.wp(path, { method: o.method, json }) : null;
    if (henji === null) return kaesu(200, j);
    if (henji === 0) throw new TypeError('Load failed');
    return kaesu(henji, henji >= 400 && henji < 500 ? { message: 'だめな理由' } : null);
  };
}
const OKURI = (junban) => (m, path, json) => (json && json.status ? junban.shift() : null); // 承認の中身を送る POST だけを、頭から順に失敗させる
const D_MAE = { ...D, '公開予定': '2020-01-06T12:00:00+09:00', '公開予定_gmt': '2020-01-06T03:00:00' }; // 公開予定の時刻を過ぎている（すぐ公開の形）
const WAKARANAI = (wake, d = D) => `事務所サイト${d === D ? 'に予約が入った' : 'で公開された'}かどうかを確かめられませんでした（${wake}）。電波の良いところで、ほかのボタンを押す前に、もう一度「承認して公開」を押してください（同じ記事を直すだけで、2本にはなりません）。`;

test('承認の返事①：入ったかどうかが分からない失敗（返事が無い・つながらない・5xx・途中で切れた）は、確かめられなかったことと押し直しを伝え、番号の無い記録から押し直しても同じ記事1本', async () => {
  for (const d of [D, D_MAE]) for (const [ireru, henji, wake] of [[true, 0, 'Load failed'], [false, 0, 'Load failed'], [true, 502, '事務所サイト 502'], [false, 503, '事務所サイト 503'], [true, 200, '返事が途中で切れました']]) {
    const t = await openArticle({ '1': { '状態': '確認待ち' } }, { d }); const before = t.rec(); sen(t, OKURI([[ireru, henji]]));
    await t.el('ok').onclick();
    assert.deepStrictEqual(t.alerts, [WAKARANAI(wake, d)]);
    assert.strictEqual(t.rec(), before); assert.strictEqual(t.W.posts.length, ireru ? 1 : 0); assert.match(await t.buttons(), /承認して公開/);
    if (ireru) t.W.posts[0].title = '前の押しで入った題';
    await t.el('ok').onclick(); // 記録に番号が無いまま、言われたとおりに押し直す
    assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, d === D ? 'future' : 'publish'); assert.strictEqual(t.W.posts[0].title, D['タイトル']);
    if (ireru) { assert.ok(t.W.calls.includes('POST /wp/v2/column/77')); assert.strictEqual(t.W.calls.filter((c) => c === 'POST /wp/v2/media').length, 1); }
    assert.strictEqual(t.G.rec['1'].wp_id, 77); assert.strictEqual(t.G.rec['1']['状態'], d === D ? '公開予定' : '公開済み');
    assert.strictEqual(t.alerts.length, 2); assert.match(t.alerts[1], d === D ? /に公開されます。$/ : /^公開しました。$/);
  }
});

test('承認の返事②：番号のある記事・先生が直した記事でも同じ。続けて途切れても1本のままで、先生の直した文は変わらない', async () => {
  for (const s of ['確認待ち', '先生が修正中']) {
    const t = await openArticle({ '1': { '状態': s, wp_id: 77, featured_media: 901 } }, { seed: [{ ...YOYAKU, status: 'draft', ...TADASHITA }] });
    sen(t, OKURI([[true, 0], [false, 504]]));
    for (let i = 0; i < 3; i++) { await t.el('ok').onclick(); await t.buttons(); }
    assert.deepStrictEqual(t.alerts.slice(0, 2), [WAKARANAI('Load failed'), WAKARANAI('事務所サイト 504')]); assert.match(t.alerts[2], /に公開されます。$/);
    assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, 'future'); assert.strictEqual(t.G.rec['1']['状態'], '公開予定');
    assert.strictEqual(t.W.posts[0].title, s === '先生が修正中' ? TADASHITA.title : D['タイトル']); assert.strictEqual(t.W.posts[0].content, s === '先生が修正中' ? TADASHITA.content : D['本文']);
  }
});

test('承認の返事③：はっきり断られたとき（鍵の誤り・4xx）と、送る前の失敗（記録の読み・記事さがし・画像の用意）は、今までの字のまま', async () => {
  const KAGI = '事務所サイトのログイン名かアプリケーションパスワードが正しくないか、取り消されています（設定で入れ直してください）。', okuru = (m, path, json) => json && json.status, sagasu = (m, path) => path.includes('?slug=');
  for (const [doko, henji, ji] of [[okuru, 400, '公開できませんでした：事務所サイト 400：だめな理由'], [okuru, 404, '公開できませんでした：事務所サイト 404：だめな理由'], [okuru, 429, '公開できませんでした：事務所サイト 429：だめな理由'], [okuru, 401, KAGI], [okuru, 403, KAGI],
    [sagasu, 0, '公開できませんでした：Load failed'], [sagasu, 502, '公開できませんでした：事務所サイト 502'], [sagasu, 401, KAGI]]) {
    const t = await openArticle({ '1': { '状態': '確認待ち' } }); const before = t.rec(); sen(t, (...a) => (doko(...a) ? [false, henji] : null));
    await t.el('ok').onclick();
    assert.deepStrictEqual(t.alerts, [ji]); assert.strictEqual(t.W.posts.length, 0); assert.strictEqual(t.rec(), before); assert.match(await t.buttons(), /承認して公開/);
  }
  for (const [name, f, ji] of [['記録の読み', (t) => { t.G.err = 'Load failed'; }, '公開できませんでした：Load failed'], ['GitHubの鍵', (t) => { t.G.err = 'KEY'; }, 'GitHubの鍵が正しくないか、期限が切れています。'], ['画像の用意', (t) => { t.ctx.uploadImage = async () => { throw new Error('Load failed'); }; }, '公開できませんでした：Load failed']]) {
    const t = await openArticle({ '1': { '状態': '確認待ち' } }); sen(t, () => null); f(t);
    await t.el('ok').onclick();
    assert.deepStrictEqual(t.alerts, [ji], name); assert.strictEqual(t.W.posts.length, 0);
  }
});

const MAC = { '状態': '先生が修正中', wp_id: 77, featured_media: 901 }; // もう1台の「自分で直す」で直している
const TOI = 'この記事は、いま「先生が修正中」になっています。送ると、事務所サイトで直した内容は、Claudeの修正版で置きかわります。よろしいですか？（やめても、書いていただいた文は残ります）';
const macKiji = () => ({ seed: [{ ...YOYAKU, status: 'draft', ...TADASHITA }] });
const yomu = (t) => { let n = 0; const f = t.ctx.ghGetJSON; t.ctx.ghGetJSON = (...a) => { n++; return f(...a); }; return () => n; }; // 書くために記録を読んだ回数

test('もう1台で直している記事への依頼①：記録する前に1回だけ確かめ、「はい」なら、そのまま送る', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } }, macKiji()); const m = kakunin(t);
  t.change(MAC); const put = t.ctx.ghPutJSON; let mae = null; t.ctx.ghPutJSON = (...a) => { mae ??= m.length; return put(...a); };
  await t.fix('題を短く');
  assert.deepStrictEqual(m, [TOI]); assert.strictEqual(mae, 1); // 書く前に聞いている
  assert.strictEqual(t.G.puts, 1); assert.strictEqual(t.G.rec['1']['状態'], '修正依頼'); assert.strictEqual(t.G.rec['1']['修正依頼'], '題を短く'); assert.strictEqual(t.G.rec['1'].wp_id, 77);
  assert.strictEqual(t.alerts.length, 1); assert.match(t.alerts[0], /^修正をお願いしました/); assert.strictEqual(t.ctx.location.hash, '#/'); assert.deepStrictEqual(t.W.calls, []);
});

test('もう1台で直している記事への依頼②：「いいえ」なら何も書かず、書いた文を残して、画面を今の状態で作り直す。次は案内が出て、確かめずに送れる', async () => {
  const t = await openArticle({ '1': { '状態': '確認待ち' } }, macKiji()); const m = []; t.ctx.confirm = (x) => { m.push(x); return false; };
  t.change(MAC); const before = t.rec();
  await t.fix('題を短く');
  assert.deepStrictEqual(m, [TOI]); assert.strictEqual(t.rec(), before); assert.strictEqual(t.G.puts, 0); assert.deepStrictEqual(t.W.calls, []); assert.deepStrictEqual(t.alerts, []);
  await t.buttons(); assert.match(t.el('view').innerHTML, /事務所サイトで直したあと、下の「承認して公開」を押してください/); assert.strictEqual(t.ctx.location.hash, '#/a/1');
  t.el('fixtext').value = ''; t.el('fix').onclick();
  assert.strictEqual(t.el('fixtext').value, '題を短く'); assert.match(t.el('fixbox').innerHTML, /<b>事務所サイトで直した内容は、Claudeの修正版で置きかわります。<\/b>/);
  await t.el('sendfix').onclick();
  assert.strictEqual(m.length, 1); assert.strictEqual(t.G.rec['1']['状態'], '修正依頼'); assert.strictEqual(t.G.rec['1']['修正依頼'], '題を短く');
});

test('もう1台で直している記事への依頼③：そのほかの形では、確かめも読み書きも1回も増えない', async () => {
  for (const [hiraita, ima, okuru] of [['確認待ち', null, true], ['先生が修正中', null, true], ['先生が修正中', { '状態': '確認待ち' }, true],
    ['確認待ち', SHONIN, false], ['先生が修正中', SHONIN, false], ['確認待ち', { '状態': '修正依頼', '修正依頼': '先の文' }, false], ['確認待ち', { '状態': '公開済み' }, false]]) {
    const t = await openArticle({ '1': { ...MAC, '状態': hiraita } }, macKiji()); const m = kakunin(t), n = yomu(t); if (ima) t.change(ima);
    await t.fix('題を短く'); const kata = hiraita + '→' + (ima ? ima['状態'] : '同じ');
    assert.deepStrictEqual(m, [], kata); assert.strictEqual(n(), 1, kata); assert.strictEqual(t.G.puts, okuru ? 1 : 0, kata); assert.strictEqual(t.alerts.length, 1, kata);
    assert.strictEqual(t.alerts[0].startsWith(okuru ? '修正をお願いしました' : SUMI), true, kata);
  }
  for (const hiraita of ['確認待ち', '先生が修正中']) for (const [dame, puts] of [['lost', 1], ['yomenai', 0]]) { // 電波の失敗（書けたのに返事だけ途切れた・記録を読めない）も、今までの字だけ
    const t = await openArticle({ '1': { ...MAC, '状態': hiraita } }, macKiji()); const m = kakunin(t);
    if (dame === 'lost') t.G.lost = true; else t.ctx.ghGetJSON = async () => { throw new Error('Load failed'); };
    await t.fix('題を短く');
    assert.deepStrictEqual(m, [], hiraita + dame); assert.deepStrictEqual(t.alerts, ['送れませんでした：Load failed']); assert.strictEqual(t.G.puts, puts); assert.strictEqual(t.el('fixtext').value, '題を短く');
  }
});

test('もう1台で直している記事への依頼④：読んでから書くまでに、もう1台が「自分で直す」を押しても、書く前に確かめる', async () => {
  for (const hai of [true, false]) {
    const t = await openArticle({ '1': { '状態': '確認待ち' } }, macKiji()); const m = []; t.ctx.confirm = (x) => { m.push(x); return hai; };
    let after; t.G.beforePut = () => { t.change(MAC); after = t.rec(); };
    await t.fix('題を短く');
    assert.deepStrictEqual(m, [TOI]); assert.strictEqual(t.G.puts, hai ? 1 : 0);
    if (hai) assert.strictEqual(t.G.rec['1']['状態'], '修正依頼'); else assert.strictEqual(t.rec(), after);
  }
});

test('もう1台で直している記事への依頼⑤：確かめているあいだに承認されたら、書かずに断る。「はい」のあと返事だけ途切れて押し直しても、依頼は1回で、もう聞かない', async () => {
  const a = await openArticle({ '1': { '状態': '確認待ち' } }, macKiji()); let after; a.change(MAC);
  a.ctx.confirm = () => { a.change(SHONIN); after = a.rec(); return true; };
  await a.fix('題を短く');
  assert.strictEqual(a.rec(), after); assert.strictEqual(a.G.puts, 0); assert.strictEqual(a.alerts.length, 1); assert.ok(a.alerts[0].startsWith(SUMI), a.alerts[0]); assert.match(await a.buttons(), /公開予定を取り消す/);
  const b = await openArticle({ '1': { '状態': '確認待ち' } }, macKiji()); const m = kakunin(b); b.change(MAC); b.G.lost = true;
  await b.fix('題を短く'); assert.match(b.alerts[0], /送れませんでした：Load failed/); assert.strictEqual(b.el('fixtext').value, '題を短く');
  await b.el('sendfix').onclick();
  assert.deepStrictEqual(m, [TOI]); assert.strictEqual(b.G.puts, 1); assert.match(b.alerts[1], /^修正をお願いしました/); assert.strictEqual(b.G.rec['1']['修正依頼'], '題を短く');
});

// ---------- 仕上げ2（2026-12-24 追加。断ったときの字が約束する文を端末に残す・時刻を過ぎた記事に「取り消し」をすすめない・下書きでなくなった記事を知らせずに入れ直さない） ----------
test('断られた文①：アプリを閉じて開き直しても残り、直って届いたあとの欄に出る。送れたら、もう出ない', async () => {
  const a = await openArticle({ '1': { '状態': '確認待ち' } }); const hajime = Object.keys(a.keys);
  a.G.lost = true; await a.fix('題を短く'); assert.match(a.alerts[0], /送れませんでした/); // 届いたのに、返事だけ途切れた
  await a.fix('題を短く。図も足して'); // 文を足して、もう一度
  assert.match(a.alerts[1], /先のご依頼をClaudeが直しています。.*文は残してあります/);
  assert.deepStrictEqual(Object.keys(a.keys).filter((k) => !hajime.includes(k)), ['ki_fix_1']); // もう1つのアプリ（同じアドレスの下）や鍵の名前と、ぶつからない
  const b = await openArticle({ '1': { '状態': '確認待ち', '前の修正依頼': '題を短く' } }, { keys: a.keys }); // 直って届いてから、アプリを開き直した
  b.ctx.openFix(2, {}); assert.strictEqual(b.el('fixtext').value, ''); // ほかの記事には出ない
  b.el('fix').onclick(); assert.strictEqual(b.el('fixtext').value, '題を短く。図も足して');
  await b.el('sendfix').onclick(); assert.match(b.alerts[0], /^修正をお願いしました/); assert.strictEqual(b.G.rec['1']['修正依頼'], '題を短く。図も足して');
  assert.deepStrictEqual(Object.keys(b.keys), hajime);
  const c = await openArticle({ '1': { '状態': '確認待ち' } }, { keys: b.keys }); c.el('fix').onclick();
  assert.strictEqual(c.el('fixtext').value, '');
});

test('断られた文②：確かめの「いいえ」のあと・「自分で直す」で断られたあとの文も、アプリを閉じても残る', async () => {
  const a = await openArticle({ '1': { '状態': '確認待ち' } }, macKiji()); a.ctx.confirm = () => false; a.change(MAC);
  await a.fix('題を短く');
  const b = await openArticle({ '1': { '状態': '確認待ち' } }); b.el('fix').onclick(); b.el('fixtext').value = '長い書きかけ'; b.G.d = D2;
  await b.el('self').onclick();
  for (const [t, ji] of [[a, '題を短く'], [b, '長い書きかけ']]) {
    const u = await openArticle({ '1': { '状態': '確認待ち' } }, { keys: t.keys }); u.el('fix').onclick();
    assert.strictEqual(u.el('fixtext').value, ji);
  }
});

test('断りの字：公開の時刻を過ぎた記事では、公開中の記事を消す「取り消し」をすすめない。時刻の前は、時刻になる前に押すことを伝える', async () => {
  for (const [toki, ji] of [['2020-01-06T12:00:00+09:00', 'もう公開の時刻を過ぎています。この依頼は送っていません。直すときは、「公開予定を取り消す」は押さずに（押すと、公開中の記事が見えなくなります）、Claudeにお知らせください。'],
    [SHONIN['公開予定'], 'この依頼は送っていません。直すときは、公開の時刻になる前に、下の「公開予定を取り消す」を押してから、もう一度「直してほしい」を押してください（書いていただいた文は残してあります）。']]) {
    const t = await openArticle({ '1': { '状態': '確認待ち' } }, { seed: [YOYAKU] });
    t.change({ ...SHONIN, '公開予定': toki }); const before = t.rec();
    await t.fix('題を短く');
    assert.deepStrictEqual(t.alerts, [SUMI + ji]); assert.strictEqual(t.rec(), before); assert.strictEqual(t.writes(), 0);
  }
  const u = await openArticle({ '1': { '状態': '確認待ち' } }); u.change({ '状態': '修正依頼', '修正依頼': '先の文', '公開予定': '2020-01-06T12:00:00+09:00' }); // 公開されていない記事は、時刻を過ぎていても今までの字
  await u.fix('題を短く'); assert.match(u.alerts[0], /先のご依頼をClaudeが直しています。.*文は残してあります/); assert.doesNotMatch(u.alerts[0], /時刻を過ぎています/);
});

test('自分で直す⑫：記録だけ失敗したあと、先生が編集画面で予約やレビュー待ちにしていたら、知らせずに入れ直さない。一度止めて伝え、次の押しでは窓で伝えてから入れ直す', async () => {
  for (const status of ['future', 'pending', 'private']) for (const [rec, seed] of [[{ '状態': '確認待ち' }, []], [{ '状態': '確認待ち', wp_id: 77 }, [FURUI_KIJI]]]) {
    const t = await openArticle({ '1': rec }, { seed }); const m = kakunin(t);
    kirokuNG(t); await t.el('self').onclick(); await t.buttons();
    Object.assign(t.W.posts[0], TADASHITA, { status }); const n = t.writes(), before = t.rec();
    await t.el('self').onclick(); await t.buttons();
    assert.doesNotMatch(m[1], OKIKAE); assert.strictEqual(t.alerts[1], 'この記事は、事務所サイトで下書きではなくなっています（編集画面での予約・レビュー待ちなど）。何も変えていません。もう一度「事務所サイトで自分で直す」を押すと、この画面の文の下書きに入れ直します。編集画面で直した文も、入れた予約もなくなるので、直した文は先に写しておいてください。');
    assert.strictEqual(t.writes(), n); assert.strictEqual(t.rec(), before); assert.strictEqual(t.W.posts[0].title, TADASHITA.title); assert.strictEqual(t.W.posts[0].status, status);
    assert.strictEqual(t.wins[1].closed, true); assert.strictEqual(t.wins[1].location.href, undefined);
    await t.el('self').onclick(); await t.buttons();
    assert.match(m[2], OKIKAE); assert.strictEqual(m.length, 3); assert.strictEqual(t.alerts.length, 2);
    assert.strictEqual(t.W.posts.length, 1); assert.strictEqual(t.W.posts[0].status, 'draft'); assert.strictEqual(t.W.posts[0].title, D['タイトル']); assert.strictEqual(t.G.rec['1']['状態'], '先生が修正中');
  }
  const u = await openArticle({ '1': { '状態': '確認待ち' } }); kirokuNG(u); await u.el('self').onclick(); await u.buttons(); u.W.posts.length = 0; // 下書きが消されていたら、消える文は無いので、止めずに作る
  await u.el('self').onclick(); assert.strictEqual(u.alerts.length, 1); assert.strictEqual(u.W.posts.length, 1); assert.strictEqual(u.G.rec['1'].wp_id, u.W.posts[0].id);
});

(async () => {
  let ng = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('OK  ' + name); }
    catch (e) { ng++; console.log('NG  ' + name + '\n    ' + String(e.message).split('\n').join('\n    ')); }
  }
  console.log(ng ? `${ng}件 NG（${tests.length}件中）` : `すべて OK（${tests.length}件）`);
  process.exit(ng ? 1 : 0);
})();
