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
    shiftEnglish: true, // 中文模式按住 Shift 打英文
    extraCtrl: true, // Ctrl+Shift+2～8、Ctrl+Shift+' 輸出全形符號
    inline: true, // 組字內容直接顯示在輸入框的游標處
    learning: true,
    showBadge: true,
    disabledSites: [],
  },
};
