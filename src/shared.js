'use strict';
/** 背景頁、內容腳本、設定頁共用的預設值 */
/* exported IME_DEFAULTS */
var IME_DEFAULTS = {
  state: { chinese: false, scheme: 'zhuyin', fullWidth: false },
  settings: {
    shiftToggle: 'single', // single：單按 Shift；double：按兩下 Shift；off：不用 Shift
    doubleCtrl: true, // 按兩下 Ctrl 切換輸入法
    schemes: ['zhuyin', 'pinyin', 'cangjie'],
    pageSize: 9,
    maxSyllables: 20,
    fontSize: 18,
    associated: false,
    chinesePunct: false,
    learning: true,
    showBadge: true,
    disabledSites: [],
  },
};
