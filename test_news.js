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

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('ok   ' + name); }
    catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.message).split('\n').join('\n     ')); }
  }
  console.log(failed ? `${failed}件 失敗（全${tests.length}件）` : `${tests.length}件 OK`);
  process.exit(failed ? 1 : 0);
})();
