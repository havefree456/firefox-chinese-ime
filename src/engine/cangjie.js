'use strict';
/**
 * 倉頡輸入（字碼來源：Unicode Unihan kCangjie），依常用度排序
 *
 *  a日 b月 c金 d木 e水 f火 g土 h竹 i戈 j十 k大 l中 m一
 *  n弓 o人 p心 q手 r口 s尸 t廿 u山 v女 w田 x難 y卜 z重
 *
 *  最多五碼；* 為萬用字元（例如 a*r）
 *  空白鍵：選擇反白的候選字；1–9：選字；- =：翻頁；Enter：送出組字區（有字碼時先選反白的字）
 *  選好的字留在組字區，符號、數字依序放進組字區
 */

const { applyPreference } = require('./dictionary');
const { CandidateList, lastCharOf } = require('./candidates');
const { Punctuator } = require('./punctuation');

const RADICALS = '日月金木水火土竹戈十大中一弓人心手口尸廿山女田難卜重';
const MAX_CODE = 5;
const MAX_PREFIX = 100;
const identity = (t) => t;

class CangjieScheme {
  /**
   * @param {import('../dictionary').CangjieDictionary} dict
   * @param {import('../dictionary').UserModel} user
   * @param {{pageSize:number, chinesePunct:boolean}} options
   */
  constructor(dict, user, options) {
    this.dict = dict;
    this.user = user;
    this.options = options;
    this.punct = new Punctuator('letters');
    this.reset();
  }

  get id() {
    return 'cangjie';
  }

  reset() {
    this.text = []; // 組字區中已選好的字與符號
    this.code = '';
    this.cand = null;
  }

  isComposing() {
    return this.code.length > 0 || this.text.length > 0;
  }

  handle(input) {
    return input.kind === 'char' ? this._char(input.ch, input.lastChar) : this._key(input.name);
  }

  _char(ch, lastChar) {
    // 中文模式只輸入中文：大寫字母（Caps Lock 或 Shift）一律當成小寫的倉頡碼
    if (/^[A-Z]$/.test(ch)) ch = ch.toLowerCase();
    if (/^[a-z]$/.test(ch)) {
      if (this.code.replace(/\*/g, '').length >= MAX_CODE) return { bell: '倉頡碼最多五碼' };
      this.code += ch;
      this._refresh();
      return {};
    }
    if (this.code) {
      if (ch === '*') {
        if (!this.code.endsWith('*')) this.code += '*';
        this._refresh();
        return {};
      }
      if (/^[1-9]$/.test(ch)) {
        const item = this.cand && this.cand.pick(Number(ch) - 1);
        return item ? this._select(item) : {};
      }
      if (ch === ' ') {
        const item = this.cand && this.cand.current();
        return item ? this._select(item) : { bell: '查無此字碼' };
      }
      if (ch === '-') {
        if (this.cand) this.cand.prevPage();
        return {};
      }
      if (ch === '=') {
        if (this.cand) this.cand.nextPage();
        return {};
      }
      if (ch === '0') return {};
    }
    // 其他字元（標點、數字）：組字區有內容時依序放進組字區，否則直接輸入
    this._settle();
    const punct = this.options.chinesePunct ? this.punct.convert(ch, lastCharOf(this.text.join('')) || lastChar) : null;
    const sym = punct || ch;
    return this.text.length ? this.insertLiteral(sym) : { commit: (this.options.width || identity)(sym) };
  }

  _key(name) {
    if (!this.isComposing()) return { passthrough: true };
    switch (name) {
      case 'Backspace':
        if (this.code) {
          this.code = this.code.slice(0, -1);
          if (this.code) this._refresh();
          else this.cand = null;
        } else this.text.pop();
        return {};
      case 'Enter':
        return { commit: this.flush() };
      case 'Escape':
        this.reset();
        return {};
      case 'Tab':
        if (this.hasWindow()) {
          if (this.cand.expanded) this.cand.move(1);
          else this.cand.expanded = true;
          return {};
        }
        return { commit: this.flush(), passthrough: true };
      // ↑↓ 移動反白，←→ 換頁；展開成表格後為上下左右移動
      case 'Up':
        if (this.cand) this.cand.expanded ? this.cand.moveRow(-1) : this.cand.move(-1);
        return {};
      case 'Down':
        if (this.cand) this.cand.expanded ? this.cand.moveRow(1) : this.cand.move(1);
        return {};
      case 'Left':
        if (this.cand) this.cand.expanded ? this.cand.move(-1) : this.cand.prevPage();
        return {};
      case 'Right':
        if (this.cand) this.cand.expanded ? this.cand.move(1) : this.cand.nextPage();
        return {};
      case 'PageUp':
        if (this.cand) this.cand.prevPage();
        return {};
      case 'PageDown':
        if (this.cand) this.cand.nextPage();
        return {};
      default:
        return {};
    }
  }

  hasWindow() {
    return !!(this.cand && this.cand.length);
  }

  /** 表格檢視（清單）選取第 index 個候選字 */
  selectAt(index) {
    const item = this.cand && this.cand.items[index];
    return item ? this._select(item) : {};
  }

  _lookup() {
    const code = this.code;
    if (code.includes('*')) return this.dict.wildcard(code).map((text) => ({ text }));
    const exact = applyPreference(
      this.dict.exact(code).map((text) => ({ text })),
      this.user.preferred('cangjie:' + code)
    );
    const more = code.length < MAX_CODE ? this.dict.prefix(code, MAX_PREFIX).map((text) => ({ text })) : [];
    return exact.concat(more.map((e) => ({ ...e, prefix: true })));
  }

  _refresh() {
    this.cand = new CandidateList(this._lookup(), this.options.pageSize);
  }

  _learn(item) {
    if (!this.code.includes('*') && !item.prefix) this.user.pick('cangjie:' + this.code, item.text);
  }

  _select(item) {
    this._learn(item);
    this.text.push(item.text); // 選好的字留在組字區，按 Enter 才送出
    this.code = '';
    this.cand = null;
    return this._checkLimit();
  }

  /** 有候選字的字碼先選反白的字，查不到字的字碼刪掉 */
  _settle() {
    const item = this.code && this.cand && this.cand.current();
    if (item) {
      this._learn(item);
      this.text.push(item.text);
    }
    this.code = '';
    this.cand = null;
  }

  _checkLimit() {
    const max = Math.max(4, this.options.maxSyllables | 0);
    const commit = this.text.splice(0, Math.max(0, this.text.length - max)).join('');
    return commit ? { commit } : {};
  }

  /** 送出組字區（有字碼時加上反白的候選字；沒有候選字則捨棄字碼） */
  flush() {
    this._settle();
    const out = this.text.join('');
    this.reset();
    return out;
  }

  /** 把數字、英文、符號依序放進組字區 */
  insertLiteral(text) {
    this._settle();
    this.text.push(...(this.options.width || identity)(text));
    return this._checkLimit();
  }

  /** 切換成英文：刪除沒打完的倉頡碼，已選好的字留在組字區 */
  leaveChinese() {
    this.code = '';
    this.cand = null;
  }

  view() {
    const pre = this.text.join('') + [...this.code].map((c) => (c === '*' ? '＊' : RADICALS[c.charCodeAt(0) - 97])).join('');
    return {
      preedit: pre,
      caret: null,
      candidates: this.cand && this.cand.length ? this.cand.view() : null,
    };
  }
}

module.exports = { CangjieScheme, RADICALS };
