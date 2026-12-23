'use strict';
/** 在網頁框架中延遲載入詞庫；按鍵處理必須同步，所以引擎直接在內容腳本中執行 */
const { BopomofoDictionary, CangjieDictionary, PinyinTable } = require('../engine/dictionary');
const { ZhuyinScheme } = require('../engine/zhuyin');
const { PinyinScheme } = require('../engine/pinyin');
const { CangjieScheme } = require('../engine/cangjie');
const { Big5Table } = require('../engine/special');

const LABELS = { zhuyin: '注音', pinyin: '拼音', cangjie: '倉頡' };

class Engine {
  constructor() {
    this.parts = {}; // 檔名 → 已建立索引的詞庫
  }

  get files() {
    return Object.keys(this.parts);
  }

  /** files：{檔名: 內容} */
  add(files) {
    const make = {
      'bopomofo.txt': (t) => new BopomofoDictionary(t),
      'cangjie.txt': (t) => new CangjieDictionary(t),
      'pinyin.json': (t) => new PinyinTable(t),
      'big5.txt': (t) => new Big5Table(t),
    };
    for (const [name, text] of Object.entries(files)) if (!this.parts[name]) this.parts[name] = make[name](text);
  }

  create(id, user, options) {
    const p = this.parts;
    if (id === 'pinyin') return new PinyinScheme(p['bopomofo.txt'], p['pinyin.json'], user, options);
    if (id === 'cangjie') return new CangjieScheme(p['cangjie.txt'], user, options);
    return new ZhuyinScheme(p['bopomofo.txt'], user, options);
  }

  big5(code) {
    return this.parts['big5.txt'] ? this.parts['big5.txt'].lookup(code) : null;
  }
}

module.exports = { Engine, LABELS };
