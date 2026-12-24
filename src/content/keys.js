'use strict';
/** 把鍵盤事件換成交給輸入法的輸入（不碰網頁，可用 Node.js 單獨測試） */

const NUMPAD = 3; // KeyboardEvent.DOM_KEY_LOCATION_NUMPAD

/**
 * 是否為按著 Shift 打的英文字母。
 * 真的按著 Shift 時，大小寫會與 Caps Lock 相反（平常大寫，Caps Lock 開著時小寫）。
 * 大小寫與 Caps Lock 相同，表示 Shift 沒有作用在這個字母上：是遠端桌面在按鍵前後自動補上的，不算按了 Shift。
 */
function isShiftLetter(e) {
  if (!e.shiftKey || !/^[A-Za-z]$/.test(e.key)) return false;
  return (e.key !== e.key.toLowerCase()) !== e.getModifierState('CapsLock');
}

/**
 * 中文模式下打出一個字元：literal 為原樣輸入（數字鍵盤、Shift+字母），char 為交給輸入法的按鍵。
 * @param {boolean} shiftEnglish 設定「按住 Shift 打英文」
 */
function charInput(e, shiftEnglish) {
  return { kind: e.location === NUMPAD || (shiftEnglish && isShiftLetter(e)) ? 'literal' : 'char', ch: e.key };
}

module.exports = { isShiftLetter, charInput };
