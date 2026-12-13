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

(async () => {
  let ng = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('OK  ' + name); }
    catch (e) { ng++; console.log('NG  ' + name + '\n    ' + String(e.message).split('\n').join('\n    ')); }
  }
  console.log(ng ? `${ng}件 NG（${tests.length}件中）` : `すべて OK（${tests.length}件）`);
  process.exit(ng ? 1 : 0);
})();
