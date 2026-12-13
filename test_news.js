// news.js（事務所サイトのお知らせの欄）のテスト。動かし方：node test_news.js（GitHub・WordPress にはつながない）
'use strict';
const assert = require('node:assert');
const n = require('./news.js');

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

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('ok   ' + name); }
    catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.message).split('\n').join('\n     ')); }
  }
  console.log(failed ? `${failed}件 失敗（全${tests.length}件）` : `${tests.length}件 OK`);
  process.exit(failed ? 1 : 0);
})();
