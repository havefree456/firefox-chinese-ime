'use strict';

const EXPANDED_COLUMNS = 5;

/** 分頁候選字清單，直式排列；可往右展開成表格，每一欄是一頁（與微軟注音相同） */
class CandidateList {
  /**
   * @param {Array<{text:string}>} items
   * @param {number} pageSize
   * @param {'normal'|'assoc'} kind normal：轉換候選字；assoc：關聯詞
   */
  constructor(items, pageSize, kind = 'normal') {
    this.items = items;
    this.pageSize = Math.max(1, pageSize | 0);
    this.index = 0;
    this.expanded = false;
    this.firstColumn = 0; // 展開時最左邊那一欄的頁碼
    this.kind = kind;
  }

  get length() {
    return this.items.length;
  }

  get page() {
    return Math.floor(this.index / this.pageSize);
  }

  get pageCount() {
    return Math.max(1, Math.ceil(this.items.length / this.pageSize));
  }

  pageItems() {
    const s = this.page * this.pageSize;
    return this.items.slice(s, s + this.pageSize);
  }

  /** 目前反白項目在本頁中的位置 */
  get highlight() {
    return this.index - this.page * this.pageSize;
  }

  current() {
    return this.items[this.index] || null;
  }

  /** 依本頁編號（0 起算）取得項目 */
  pick(k) {
    if (k < 0 || k >= this.pageSize) return null;
    return this.items[this.page * this.pageSize + k] || null;
  }

  move(delta) {
    const n = this.items.length;
    if (!n) return;
    this.index = (((this.index + delta) % n) + n) % n;
  }

  /** 展開時左右移動一欄（一頁），停在同一列；已經在最旁邊時不動 */
  moveColumn(delta) {
    const page = this.page + delta;
    if (page < 0 || page >= this.pageCount) return;
    this.index = Math.min(this.items.length - 1, this.index + delta * this.pageSize);
  }

  nextPage() {
    const pc = this.pageCount;
    if (pc <= 1) return;
    this.index = ((this.page + 1) % pc) * this.pageSize;
  }

  prevPage() {
    const pc = this.pageCount;
    if (pc <= 1) return;
    this.index = ((this.page - 1 + pc) % pc) * this.pageSize;
  }

  view() {
    const v = {
      base: this.page * this.pageSize,
      pageSize: this.pageSize,
      items: this.pageItems().map((i) => i.text),
      highlight: this.highlight,
      page: this.page,
      pageCount: this.pageCount,
      expanded: this.expanded,
      kind: this.kind,
    };
    if (this.expanded) {
      // 反白移出畫面時才捲動，其餘時候各欄位置不變
      this.firstColumn = Math.min(this.page, Math.max(this.firstColumn, this.page - EXPANDED_COLUMNS + 1));
      v.columns = [];
      for (let p = this.firstColumn; p < Math.min(this.pageCount, this.firstColumn + EXPANDED_COLUMNS); p++) {
        const base = p * this.pageSize;
        v.columns.push({ base, items: this.items.slice(base, base + this.pageSize).map((i) => i.text), active: p === this.page });
      }
    }
    return v;
  }
}

/** 取字串最後一個字元（以 code point 計） */
function lastCharOf(s) {
  if (!s) return '';
  const arr = [...s];
  return arr[arr.length - 1];
}

module.exports = { CandidateList, lastCharOf };
