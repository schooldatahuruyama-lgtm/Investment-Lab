// 公開用ルールの構造と参加コードの確認
const test = require('node:test');
const assert = require('node:assert/strict');
const { rules } = require('../docs/setup/rules.json');
const { CODE_CHARS, STATE_MAX } = require('../js/room.js');

test('決まりはルートで拒否し、必要な場所で個別に許可する', () => {
  assert.equal(rules['.read'], false);
  assert.equal(rules['.write'], false);
  for (const [parent, children] of [
    [rules, ['teachers', 'teacherRooms', 'codes', 'rooms']],
    [rules.rooms.$room, ['meta', 'seats', 'students', 'summary', 'evals']]
  ]) {
    for (const child of children) assert.ok(parent[child]);
  }
});

test('生成する参加コードの文字は公開用ルールに合う', () => {
  const rule = rules.codes.$code['.validate'];
  const pattern = new RegExp(rule.match(/\$code\.matches\(\/([^/]+)\//)[1]);
  for (const char of CODE_CHARS) assert.match(char.repeat(6), pattern);
});

test('公開用ルールは forced と月ごとのイベントを単一値にできない', () => {
  const forced = rules.rooms.$room.meta.forced;
  assert.equal(forced['.validate'], 'newData.hasChildren()');
  assert.match(forced.$month['.validate'], /newData\.hasChildren\(\)/);
});

test('商品の ID と種・月の整数条件は公開用ルールに合う', () => {
  const { PRODUCTS } = require('../js/data.js');
  const meta = rules.rooms.$room.meta;
  assert.equal(meta.products['.validate'], 'newData.hasChildren()');
  const rule = meta.products.$id['.validate'];
  const pattern = new RegExp(rule.match(/\$id\.matches\(\/([^/]+)\//)[1]);
  for (const { id } of PRODUCTS) assert.match(id, pattern);
  for (const id of ['x_unknown', '']) assert.doesNotMatch(id, pattern);
  for (const key of ['seed', 'month']) assert.match(meta[key]['.validate'], /% 1 === 0/);
});

test('記録の文字数の上限は公開用ルールと合う', () => {
  const rule = rules.rooms.$room.students.$no.state['.validate'];
  assert.equal(STATE_MAX, Number(rule.match(/\.length <= (\d+)/)[1]));
});

test('公開用ルールのモードは作成時の資産形成・人生設計だけを受け付ける', () => {
  const meta = rules.rooms.$room.meta;
  assert.equal(meta.mode['.validate'], "newData.val() === 'saving' || newData.val() === 'life'");
  assert.match(meta['.validate'], /!data\.exists\(\) \|\| .*newData\.child\('mode'\)\.val\(\) === data\.child\('mode'\)\.val\(\)/);
  assert.doesNotMatch(meta['.validate'].split('&&')[0], /'mode'/);
});
