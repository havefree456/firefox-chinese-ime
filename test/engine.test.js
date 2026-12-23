'use strict';
// 執行：node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Engine } = require('../src/content/engine');
const { TapDetector } = require('../src/content/taps');
const { UserModel } = require('../src/engine/dictionary');
const { ctrlSymbol } = require('../src/engine/punctuation');
const { SpecialInput } = require('../src/engine/special');
const { LAYOUT, TONES } = require('../src/engine/zhuyin');

const engine = new Engine();
const DATA = path.join(__dirname, '..', 'data');
engine.add(Object.fromEntries(fs.readdirSync(DATA).map((f) => [f, fs.readFileSync(path.join(DATA, f), 'utf8')])));
const make = (id, user = new UserModel(), o = {}) => engine.create(id, user, { pageSize: 9, maxSyllables: 20, ...o });

function type(scheme, keys) {
  let out = '';
  for (const m of keys.matchAll(/\{(\w+)\}|([\s\S])/g)) {
    const r = scheme.handle(m[1] ? { kind: 'key', name: m[1] } : { kind: 'char', ch: m[2], lastChar: [...out].pop() || '' });
    out += r.commit || '';
    if (r.passthrough) out += `<${m[1]}>`;
  }
  return out;
}
const pre = (s) => s.view().preedit;
const REV = {};
for (const [k, v] of [...Object.entries(LAYOUT), ...Object.entries(TONES)]) REV[v] = k;
const keysFor = (r) => [...r].map((c) => REV[c]).join('') + (/[ˊˇˋ˙]$/.test(r) ? '' : ' ');

test('注音：小麥注音官方整句轉換斷言', () => {
  let n = 0;
  for (const line of fs.readFileSync(path.join(__dirname, 'asserts.txt'), 'utf8').split(/\r?\n/)) {
    const f = line.trim().split(/\s+/);
    if (f.length < 2 || line.startsWith('#')) continue;
    const reading = f.find((x) => /[ㄅ-ㄩ]/.test(x));
    const text = f.find((x) => x !== reading);
    const s = make('zhuyin', undefined, { maxSyllables: 60 });
    type(s, reading.split('-').map(keysFor).join(''));
    assert.equal(s.flush(), text.replace(/-/g, '')); // 斷言檔以 - 標示詞界
    n++;
  }
  assert.ok(n >= 10, '斷言數：' + n);
});

test('注音：整句、選字、Esc、切換英文', () => {
  const s = make('zhuyin');
  assert.equal(type(s, 'su3cl3{Enter}'), '你好');
  assert.equal(type(s, '5j/ jp6 1{Esc}'.replace('{Esc}', '{Escape}')), '');
  assert.equal(s.isComposing(), false);
  type(s, 'su3cl3s');
  s.leaveChinese();
  s.insertLiteral('ab');
  assert.equal(pre(s), '你好ab');
  assert.equal(type(s, '{Enter}'), '你好ab');
  assert.equal(type(s, '{Enter}'), '<Enter>');
});

test('符號：不按 Ctrl 為半形，chinesePunct 開啟時為中文標點', () => {
  assert.equal(type(make('zhuyin'), 'su3cl3?{Enter}'), '你好?');
  assert.equal(type(make('zhuyin', undefined, { chinesePunct: true }), 'su3cl3?{Enter}'), '你好？');
  assert.equal(type(make('zhuyin'), '!'), '!');
  assert.deepEqual([',', '.', "'", '[', '?', '/', 'a'].map(ctrlSymbol), ['，', '。', '、', '【', '？', null, null]);
});

test('選字學習：學過的詞要贏過拆開的單字（矩陣乘法）', () => {
  for (const [id, keys, word] of [['zhuyin', 'ru35p4', '乘法'], ['pinyin', 'juzhenchengfa', '乘法']]) {
    const user = new UserModel();
    const s = make(id, user);
    if (id === 'zhuyin') {
      type(s, ['ㄐㄩˇ', 'ㄓㄣˋ', 'ㄔㄥˊ', 'ㄈㄚˇ'].map(keysFor).join(''));
      user.pick('zhuyin:ㄔㄥˊ-ㄈㄚˇ', word);
    } else {
      user.pick("pinyin:cheng'fa", word);
      type(s, keys);
    }
    assert.equal(s.flush(), '矩陣乘法');
  }
});

test('拼音：選好的字留在組字區，Enter 才送出；簡拼', () => {
  const s = make('pinyin');
  assert.equal(type(s, 'woxiangyaoyigezhongwenshurufa '), '');
  assert.equal(pre(s), '我想要一個中文輸入法');
  assert.equal(type(s, '{Enter}'), '我想要一個中文輸入法');
  type(s, 'zgr');
  assert.ok(s.view().candidates.items.includes('中國人'));
  s.reset();
  type(s, 'nihao {Backspace}');
  assert.equal(pre(s), "ni'hao");
});

test('倉頡：選好的字留在組字區，Enter 才送出；Backspace', () => {
  const s = make('cangjie');
  assert.equal(type(s, 'a ab '), '');
  assert.equal(pre(s), '日明'.slice(0, 1) + pre(s).slice(1));
  assert.equal([...pre(s)].length, 2);
  type(s, '{Backspace}');
  assert.equal(type(s, '{Enter}'), '日');
  assert.equal(type(s, '{Enter}'), '<Enter>');
});

test('組字區長度上限：自動送出最前面的字，不遺失內容', () => {
  for (const [id, keys, n] of [['zhuyin', 'su3cl3', 2], ['cangjie', 'a ', 1]]) {
    const s = make(id, undefined, { maxSyllables: 4 });
    const out = type(s, keys.repeat(5)) + s.flush();
    assert.equal([...out].length, 5 * n);
  }
});

test('` 特殊輸入：Unicode、Big5、符號', () => {
  const s = new SpecialInput((c) => engine.big5(c));
  const run = (keys) => {
    s.start();
    let out = '';
    for (const ch of keys) out += s.handle({ kind: 'char', ch }).commit || '';
    return out;
  };
  assert.deepEqual([run('U4e00 '), run('BA440'), run(',')], ['一', '一', '，']);
});

// ---- 單按 Shift ----
function taps(events) {
  const log = [];
  let timers = [];
  const d = new TapDetector({
    onTap: (k) => log.push('tap:' + k),
    onDouble: (k) => log.push('double:' + k),
    setTimer: (f, ms) => (timers.push({ f, at: now + ms }), timers[timers.length - 1]),
    clearTimer: (t) => (timers = timers.filter((x) => x !== t)),
  });
  let now = 0;
  const advance = (t) => {
    for (const x of timers.filter((y) => y.at <= t)) {
      timers = timers.filter((y) => y !== x);
      x.f();
    }
    now = t;
  };
  for (const [t, dir, key, mods = {}] of events) {
    advance(t);
    d['key' + dir]({ key, code: key, timeStamp: t, repeat: false, ...mods });
  }
  advance(now + 1000);
  return log;
}

test('單按 Shift：一般操作', () => {
  assert.deepEqual(taps([[0, 'down', 'Shift'], [90, 'up', 'Shift']]), ['tap:Shift']);
  assert.deepEqual(taps([[0, 'down', 'Shift'], [50, 'down', 'A'], [90, 'up', 'A'], [120, 'up', 'Shift']]), []);
  assert.deepEqual(taps([[0, 'down', 'Shift'], [1500, 'up', 'Shift']]), []);
  assert.deepEqual(taps([[0, 'down', 'Shift'], [80, 'up', 'Shift'], [120, 'down', 'a']]), ['tap:Shift']);
  assert.deepEqual(taps([[0, 'down', 'Control'], [80, 'up', 'Control'], [200, 'down', 'Control'], [280, 'up', 'Control']]),
    ['tap:Control', 'double:Control']);
  assert.deepEqual(taps([[0, 'down', 'Control'], [50, 'down', 'c'], [90, 'up', 'c'], [120, 'up', 'Control']]), []);
});

test('單按 Shift：遠端桌面自動放開、按回的 Shift 不算', () => {
  // Shift+Tab：真的按下 → 自動放開、Tab、自動按回 → 真的放開
  assert.deepEqual(taps([[0, 'down', 'Shift'], [150, 'up', 'Shift'], [151, 'down', 'Tab'], [152, 'down', 'Shift'],
    [220, 'up', 'Tab'], [300, 'up', 'Shift']]), []);
  // 快速打字時夾雜自動補上的 Shift
  assert.deepEqual(taps([[0, 'down', 's'], [40, 'up', 's'], [90, 'down', 'Shift'], [92, 'up', 'Shift'], [94, 'down', 'u'],
    [130, 'up', 'u'], [150, 'down', 'Shift'], [152, 'up', 'Shift'], [300, 'down', '3']]), []);
  // 慢慢打字時，按鍵前自動補上的 Shift
  assert.deepEqual(taps([[1000, 'down', 'Shift'], [1002, 'up', 'Shift'], [1004, 'down', 'u']]), []);
});

test('單按 Shift：長按時的自動重複（放開後立刻又按下）不算', () => {
  assert.deepEqual(taps([[0, 'down', 'Shift'], [500, 'up', 'Shift'], [500, 'down', 'Shift'], [530, 'up', 'Shift'],
    [530, 'down', 'Shift'], [560, 'up', 'Shift']]), []);
});

test('單按 Shift：漏收其他按鍵的 keyup 後仍可切換', () => {
  assert.deepEqual(taps([[0, 'down', 'Enter'], [2000, 'down', 'Shift'], [2080, 'up', 'Shift']]), ['tap:Shift']);
  assert.deepEqual(taps([[0, 'down', 'a'], [400, 'down', 'Shift'], [480, 'up', 'Shift']]), []); // a 還按著
});
