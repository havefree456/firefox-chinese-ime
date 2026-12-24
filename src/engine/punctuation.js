'use strict';
/**
 * 全形標點與全形字元對照。
 */

const ZHUYIN = {
  '<': '，',
  '>': '。',
  '?': '？',
  ':': '：',
  '"': '；',
  "'": '、',
  '[': '「',
  ']': '」',
  '{': '『',
  '}': '』',
  '!': '！',
  '(': '（',
  ')': '）',
  '~': '～',
};

const LETTER_BASED = {
  ',': '，',
  '.': '。',
  '?': '？',
  '!': '！',
  ':': '：',
  ';': '；',
  '\\': '、',
  '[': '「',
  ']': '」',
  '{': '『',
  '}': '』',
  '(': '（',
  ')': '）',
  '<': '《',
  '>': '》',
  '~': '～',
};

/** ` + 符號 → 全形符號；未列出的符號使用一般全形字元（U+FF01–FF5E） */
const SYMBOL_OVERRIDES = {
  "'": '、',
  ',': '，',
  '.': '。',
  ';': '；',
  '[': '「',
  ']': '」',
  '{': '『',
  '}': '』',
  '<': '《',
  '>': '》',
};

/** 一般全形轉換（全形模式用）：! – ~ → ！ – ～，空白 → 全形空白 */
function fullWidthChar(ch) {
  if (ch === ' ') return '　';
  const o = ch.length === 1 ? ch.charCodeAt(0) : 0;
  return o >= 0x21 && o <= 0x7e ? String.fromCharCode(o + 0xfee0) : ch;
}

function fullWidthText(text) {
  return text.replace(/[\x20-\x7e]/g, fullWidthChar);
}

/** ` + 符號 對應的全形符號 */
function symbolFullWidth(ch) {
  return Object.prototype.hasOwnProperty.call(SYMBOL_OVERRIDES, ch) ? SYMBOL_OVERRIDES[ch] : fullWidthChar(ch);
}

/**
 * 中文模式 Ctrl + 符號鍵 → 中文符號（依 Windows 11 微軟注音實測，另加 ～「」《》），一律放進組字區。
 * 不按 Ctrl 的符號為半形；設定 chinesePunct 開啟時才由 Punctuator 轉成中文標點。
 */
const CTRL_SYMBOLS = {
  ',': '，', '.': '。', ';': '；', "'": '、', '[': '【', ']': '】',
  '{': '｛', '}': '｝', ':': '：', '?': '？', '!': '！',
  '~': '～', '(': '「', ')': '」', '<': '《', '>': '》',
};
const EXTRA_CTRL_SYMBOLS = '@#$%^&*"'; // Ctrl+Shift+2～8、Ctrl+Shift+' → ＠＃＄％＾＆＊＂

/** @param {boolean} [extra] 是否包含 EXTRA_CTRL_SYMBOLS（設定 extraCtrl） */
function ctrlSymbol(ch, extra = true) {
  if (Object.prototype.hasOwnProperty.call(CTRL_SYMBOLS, ch)) return CTRL_SYMBOLS[ch];
  return extra && ch.length === 1 && EXTRA_CTRL_SYMBOLS.includes(ch) ? fullWidthChar(ch) : null;
}

class Punctuator {
  /** @param {'zhuyin'|'letters'} layout */
  constructor(layout) {
    this.table = layout === 'zhuyin' ? ZHUYIN : LETTER_BASED;
    this.quoteLayout = layout !== 'zhuyin';
    this.doubleOpen = false;
    this.singleOpen = false;
  }

  /**
   * 將按鍵轉為全形標點；不是標點則回傳 null。
   * lastChar：游標前一個已輸入的字元（用來判斷 3.14、1,000 這類數字）
   */
  convert(ch, lastChar) {
    if ((ch === '.' || ch === ',') && lastChar && /[0-9]/.test(lastChar)) return null;
    if (this.quoteLayout) {
      if (ch === '"') return (this.doubleOpen = !this.doubleOpen) ? '“' : '”';
      if (ch === "'") return (this.singleOpen = !this.singleOpen) ? '‘' : '’';
    }
    return Object.prototype.hasOwnProperty.call(this.table, ch) ? this.table[ch] : null;
  }
}

module.exports = { Punctuator, ZHUYIN, LETTER_BASED, fullWidthChar, fullWidthText, symbolFullWidth, ctrlSymbol };
