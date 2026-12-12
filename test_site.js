// site.js（事務所サイトの直しの欄）のテスト。動かし方：node test_site.js（GitHub にはつながない）
'use strict';
const assert = require('node:assert');
const s = require('./site.js');

const A = 'S-20261210-01', B = 'S-20261211-01', C = 'S-20261212-01', D = 'S-20261213-01';
const st = {
  '直し': {
    [A]: { '題': '料金のページの表を直す', '大小': '小', '状態': '反映済み', '反映日時': '2026-12-10 09:00' },
    [B]: { '題': '顧問のページを作り直す', '大小': '大', '状態': '承認待ち', '依頼日時': '2026-12-11 18:00' },
    [C]: { '題': '問い合わせの文を直す', '大小': '大', '状態': '承認待ち', '依頼日時': '2026-12-12 18:00' },
    [D]: { '題': 'リンクの直し', '大小': '小', '状態': '戻した', '結果': '戻しました' },
  },
  '週の報告': { '2026-12-07': [A], '2026-12-14': [D, A] },
};

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('承認待ちだけが「承認をお願いします」に入る（古い順）。ほかは新しい順', () => {
  const L = s.siteLists(st);
  assert.deepStrictEqual(L.machi, [B, C]);
  assert.deepStrictEqual(L.ichiran, [D, A]);
});

test('ほかの一覧は新しい20件まで', () => {
  const many = { '直し': {} };
  for (let i = 1; i <= 25; i++) many['直し'][`S-202612${String(i).padStart(2, '0')}-01`] = { '状態': '反映済み' };
  const L = s.siteLists(many);
  assert.strictEqual(L.ichiran.length, 20);
  assert.strictEqual(L.ichiran[0], 'S-20261225-01');
});

test('週の報告は新しい週から', () => {
  assert.deepStrictEqual(s.siteLists(st).hokoku, [{ week: '2026-12-14', ids: [D, A] }, { week: '2026-12-07', ids: [A] }]);
});

test('状態のファイルがまだないときは、どれも空', () => {
  for (const x of [null, {}, { '直し': null }]) assert.deepStrictEqual(s.siteLists(x), { machi: [], hokoku: [], ichiran: [] });
});

test('週の見出しは月曜から日曜', () => {
  assert.strictEqual(s.siteWeekLabel('2026-12-07'), '12/7（月）〜12/13（日）');
  assert.strictEqual(s.siteWeekLabel('2026-12-28'), '12/28（月）〜1/3（日）');
});

test('日時は短く（Mac の書き方とアプリの書き方のどちらも）', () => {
  assert.strictEqual(s.siteWhen('2026-12-12 10:30'), '12/12 10:30');
  assert.strictEqual(s.siteWhen('2026/12/12 9:05:00'), '12/12 9:05');
  assert.strictEqual(s.siteWhen(null), '');
});

test('カードは題を無害にして、詳しい画面へつなぐ', () => {
  const html = s.siteCard(B, { '題': '<img src=x onerror=alert(1)>', '大小': '大', '状態': '承認待ち', '依頼日時': '2026-12-11 18:00' });
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes(`href="#/site/${B}"`));
  assert.ok(html.includes('承認待ち') && html.includes('大きな直し') && html.includes('12/11 18:00'));
});

const imgBase = `事務所サイトの直し/${C}/`;
const detail = {
  '題': '<script>alert(1)</script>', '大小': '大', '状態': '承認待ち', '依頼日時': '2026-12-12 18:00',
  '理由': '<b>顧問</b>の問い合わせを増やすため', '広告ルール': '<script>x</script>比べる言葉なし',
  '写しのURL': 'https://stg.example/utsushi/retainer',
  '前と後': [
    { '説明': '見出し', '前': '顧問契約<script>', '後': '顧問のご案内' },
    { '説明': '/retainer（スマホ）', '前': 'retainer_sp_前.jpg', '後': 'retainer_sp_後.jpg' },
    { '説明': 'あやしい名前', '前': '../記事の状態.json', '後': 'a/b.jpg' },
  ],
};

test('詳しい画面は、題・理由・前後の文・広告ルールの <script> を無害にする', () => {
  const html = s.siteDetail(C, detail, imgBase);
  assert.ok(!/<script/i.test(html));
  assert.ok(!html.includes('<b>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('顧問のご案内') && html.includes('比べる言葉なし'));
});

test('画像の名前のものだけを、その直しの画像として読む', () => {
  const html = s.siteDetail(C, detail, imgBase);
  assert.ok(html.includes(`data-src="${imgBase}retainer_sp_前.jpg"`));
  assert.ok(html.includes(`data-src="${imgBase}retainer_sp_後.jpg"`));
  assert.strictEqual((html.match(/data-src=/g) || []).length, 2);
  assert.ok(html.includes('../記事の状態.json'));
});

test('新しいページ（前が文・後が画像）は、後の画面だけを「画面で見る」に出す', () => {
  const note = '（新しいページです。今の事務所サイトにはありません）';
  const d = { ...detail, '前と後': [{ '説明': '/reserve（スマホ）', '前': note, '後': 'reserve_sp_後.jpg' }] };
  const html = s.siteDetail(C, d, imgBase);
  assert.ok(html.includes('<details class="card site-shot"><summary>画面で見る：/reserve（スマホ）</summary>'));
  assert.ok(!html.includes('画面で見比べる'));
  assert.ok(html.includes(note) && html.includes('site-label">今<'));
  assert.strictEqual((html.match(/<figure>/g) || []).length, 1);
  assert.ok(html.includes('<figcaption>直したあと</figcaption>'));
  assert.ok(html.includes(`data-src="${imgBase}reserve_sp_後.jpg"`));
  assert.strictEqual((html.match(/data-src=/g) || []).length, 1);
  const bad = s.siteDetail(C, { ...detail, '前と後': [{ '説明': '<b>x</b>', '前': '<script>1</script>', '後': 'a/b.jpg' }] }, imgBase);
  assert.ok(!bad.includes('<details class="card site-shot">') && !/<script/i.test(bad));
});

test('写しへのリンクは https のときだけ', () => {
  assert.ok(s.siteDetail(C, detail, imgBase).includes('href="https://stg.example/utsushi/retainer"'));
  const bad = s.siteDetail(C, { ...detail, '写しのURL': 'javascript:alert(1)' }, imgBase);
  assert.ok(!bad.includes('javascript:'));
});

test('承認待ちのときだけボタンを出す', () => {
  const on = s.siteButtons({ '状態': '承認待ち' });
  for (const w of ['承認する', '見送る', '直してほしい']) assert.ok(on.includes(w), w);
  for (const state of ['写しで確認中', '承認', '承認不要', '見送り', '直しの依頼', '反映済み', '反映済み（記録待ち）', '戻した', '止まった', undefined]) {
    const off = s.siteButtons({ '状態': state });
    for (const w of ['承認する', '見送る', '直してほしい']) assert.ok(!off.includes(w), `${state}：${w}`);
  }
});

// GitHub の読み書きの身代わり（アプリの ghGetJSON・ghPutJSON と同じ形）
function fakeGitHub(remote, conflicts = 0) {
  const puts = [];
  globalThis.ghGetJSON = async (path) => ({ data: JSON.parse(JSON.stringify(remote.data)), sha: remote.sha, path });
  globalThis.ghPutJSON = async (path, data, sha, message) => {
    assert.strictEqual(path, '事務所サイトの直し.json');
    if (conflicts > 0) { conflicts--; remote.sha += '+'; throw new Error('CONFLICT'); }
    assert.strictEqual(sha, remote.sha);
    puts.push({ data, message });
    remote.data = data;
  };
  return puts;
}

test('ボタンは読み直してから自分の1件だけを書きかえる（ほかの直しと週の報告は残す）', async () => {
  const remote = { data: JSON.parse(JSON.stringify(st)), sha: 's1' };
  remote.data['直し'][A]['結果'] = 'Mac が書いたばかり';
  const puts = fakeGitHub(remote);
  await s.siteUpdate(B, { '状態': '承認', '承認日時': '2026/12/12 10:15:00' }, { '状態': '承認待ち', '依頼日時': '2026-12-11 18:00' });
  assert.strictEqual(puts.length, 1);
  const d = puts[0].data;
  assert.strictEqual(d['直し'][B]['状態'], '承認');
  assert.strictEqual(d['直し'][B]['題'], '顧問のページを作り直す');
  assert.strictEqual(d['直し'][A]['結果'], 'Mac が書いたばかり');
  assert.deepStrictEqual(d['週の報告'], st['週の報告']);
  assert.ok(puts[0].message.includes(B));
});

test('開いたあとに状態や依頼が変わっていたら書かない', async () => {
  for (const changed of [{ '状態': '写しで確認中' }, { '依頼日時': '2026-12-12 20:00' }]) {
    const remote = { data: JSON.parse(JSON.stringify(st)), sha: 's1' };
    Object.assign(remote.data['直し'][B], changed);
    const puts = fakeGitHub(remote);
    await assert.rejects(
      s.siteUpdate(B, { '状態': '承認' }, { '状態': '承認待ち', '依頼日時': '2026-12-11 18:00' }),
      /新しくなっています/);
    assert.strictEqual(puts.length, 0);
  }
});

test('ぶつかったら読み直してやり直す', async () => {
  const remote = { data: JSON.parse(JSON.stringify(st)), sha: 's1' };
  const puts = fakeGitHub(remote, 1);
  await s.siteUpdate(C, { '状態': '見送り' }, { '状態': '承認待ち', '依頼日時': '2026-12-12 18:00' });
  assert.strictEqual(puts.length, 1);
  assert.strictEqual(remote.data['直し'][C]['状態'], '見送り');
});

// ---------- 月の報告（事務所サイトの数.json。Mac の kazu.py が毎月3日に書く） ----------
const NOT = (ym, n) => ({ '月': ym, '数えた': false, '会社': null, '個人': null, '取材': null, '選ばず': null, '電話のタップ': null, 'フォーム送信の目安': n });
const kazu = {
  '更新': '2027-01-03 07:10', '数え始め': '2026-12-11',
  '月': [
    { '月': '2027-01', '数えた': true, '会社': 0, '個人': 1, '取材': 0, '選ばず': 0, '電話のタップ': 2, 'フォーム送信の目安': 1 },
    { '月': '2026-12', '数えた': true, '会社': 3, '個人': 2, '取材': 1, '選ばず': 0, '電話のタップ': 5, 'フォーム送信の目安': 7 },
    NOT('2026-11', 4), NOT('2026-10', 0), NOT('2026-09', 2), NOT('2026-08', 1),
  ],
};

test('月の報告は新しい月から（会社・個人・電話のタップ）。数え始めの月は途中からと分かる', () => {
  const R = s.siteMonthRows(kazu);
  assert.deepStrictEqual(R.slice(0, 2).map((r) => [r.label, r.kaisha, r.kojin, r.tel]),
    [['2027年1月', 0, 1, 2], ['2026年12月（11日から）', 3, 2, 5]]);
});

test('数えていない月は 0 件と見せず「数えていない（目安：フォーム送信 N）」。3か月まで', () => {
  const R = s.siteMonthRows(kazu);
  const not = R.filter((r) => !r.counted);
  assert.deepStrictEqual(not.map((r) => r.label), ['2026年11月', '2026年10月', '2026年9月']);
  assert.strictEqual(not[0].note, '数えていない（目安：フォーム送信 4）');
  const h = s.siteMonthTable(kazu);
  assert.ok(h.includes('数えていない（目安：フォーム送信 4）'));
  assert.ok(!h.includes('2026年8月'));
  assert.ok(h.includes('会社'));
});

test('数のファイルがまだないときは「まだありません」', () => {
  for (const x of [null, {}, { '月': null }]) {
    assert.deepStrictEqual(s.siteMonthRows(x), []);
    assert.ok(s.siteMonthTable(x).includes('まだありません'));
  }
});

test('月の表は中身をそのまま HTML にしない', () => {
  const h = s.siteMonthTable({ '数え始め': null, '月': [NOT('<b>x</b>', 1)] });
  assert.ok(!h.includes('<b>x</b>'));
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
