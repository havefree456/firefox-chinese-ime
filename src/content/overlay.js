'use strict';
/**
 * 組字內容、候選字視窗與模式標籤。放在自己的 shadow root 裡，不會更動網頁編輯器的內容。
 * 樣式全部以 element.style 設定：網頁的 CSP 可能禁止 <style>，但不會限制這種方式。
 *
 * 外觀比照微軟注音：組字內容顯示在游標處並加上虛線底線，直式候選字視窗貼在要選的字下方。
 */
const { isField } = require('./editable');
const { draw, preedit, charRect, signature, make } = require('./inline');

const LIGHT = { bg: '#ffffff', fg: '#111111', dim: '#5f6368', line: '#cccccc', foot: '#f2f2f2', hi: '#9bc9ef', hiFg: '#000000', on: '#0f6cbd' };
const DARK = { bg: '#2b2b2b', fg: '#f5f5f5', dim: '#b0b0b0', line: '#4a4a4a', foot: '#1f1f1f', hi: '#1f5f99', hiFg: '#ffffff', on: '#2b7cd3' };
const FONT = '"Noto Sans CJK TC","Noto Sans TC","WenQuanYi Micro Hei","AR PL UMing TW","Droid Sans Fallback",sans-serif';
const GAP = 2;

/** 輸入框 target 後面看得到的底色，回傳 {bg, fg}；網頁終端機的底色在別的圖層，不是輸入框的上層元素 */
function colorsBehind(target, { left, top, height }) {
  for (const el of document.elementsFromPoint(left, top + height / 2)) {
    if (el === target) continue; // 終端機的輸入框是透明的
    const bg = getComputedStyle(el).backgroundColor;
    const m = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(bg);
    if (m) return { bg, fg: 0.3 * m[1] + 0.59 * m[2] + 0.11 * m[3] < 128 ? '#ffffff' : '#000000' };
  }
  return null;
}

class Overlay {
  constructor() {
    this.host = null;
    this.hint = '';
    this.hintTimer = null;
    this.last = null; // 上一次 render 的內容，捲動、改變大小時重畫用
    this.sig = '';
    this.dark = window.matchMedia('(prefers-color-scheme: dark)');
  }

  get c() {
    return this.dark.matches ? DARK : LIGHT;
  }

  _ensure(target) {
    if (!this.host) {
      this.host = document.createElement('div');
      const s = this.host.style;
      s.setProperty('all', 'initial', 'important');
      for (const [k, v] of Object.entries({
        position: 'fixed', left: '0', top: '0', width: '0', height: '0',
        'z-index': '2147483647', 'pointer-events': 'none', display: 'block',
      })) s.setProperty(k, v, 'important');
      this.root = this.host.attachShadow({ mode: 'open' });
      this.ink = make('div', { position: 'absolute', left: '0', top: '0', userSelect: 'none' });
      const win = {
        position: 'absolute', display: 'none', pointerEvents: 'auto', boxSizing: 'border-box', width: 'max-content',
        fontFamily: FONT, whiteSpace: 'nowrap', userSelect: 'none', cursor: 'default',
      };
      this.badge = make('div', { ...win, borderRadius: '4px', overflow: 'hidden', fontSize: '13px', lineHeight: '22px', cursor: 'pointer', opacity: '.92' });
      this.panel = make('div', { ...win, borderRadius: '4px', overflow: 'hidden', boxShadow: '0 4px 12px rgba(0,0,0,.25)', lineHeight: '1.45' });
      this.note = make('div', { ...win, pointerEvents: 'none', borderRadius: '4px', padding: '1px 8px', fontSize: '15px', lineHeight: '1.5', color: '#fff', background: 'rgba(32,32,32,.92)' });
      this.root.append(this.ink, this.badge, this.panel, this.note);
    }
    // 對話框（showModal）與全螢幕元素在最上層，標籤必須放在裡面才看得到
    let parent = document.fullscreenElement || document.documentElement;
    for (let n = target; n; n = n.parentNode || n.host) {
      if (n.localName === 'dialog' && n.open) {
        parent = n;
        break;
      }
    }
    if (parent && isField(parent)) parent = document.documentElement;
    if (this.host.parentNode !== parent) parent.appendChild(this.host);
  }

  /** 事件是否發生在本套件的畫面上；是的話回傳 {action, value}（沒有動作時 action 為空） */
  hit(e) {
    if (!this.host) return null;
    const path = e.composedPath();
    if (!path.includes(this.host)) return null;
    for (const n of path) {
      if (n === this.host) break;
      if (n.dataset && n.dataset.action) return { action: n.dataset.action, value: n.dataset.value };
    }
    return { action: '' };
  }

  hide() {
    this.last = null;
    if (!this.host) return;
    this.ink.textContent = '';
    for (const el of [this.panel, this.badge, this.note]) el.style.display = 'none';
  }

  /** 短暫顯示提示訊息 */
  flash(text, redraw) {
    clearTimeout(this.hintTimer);
    this.hint = text;
    this.hintTimer = setTimeout(() => {
      this.hint = '';
      redraw();
    }, 1200);
  }

  /**
   * v：{preedit, caret, anchor, candidates}；m：{chinese, label, fullWidth, showBadge, fontSize, inline}
   */
  render(target, v, m) {
    this._ensure(target);
    this.last = [target, v, m];
    this.sig = signature(target);
    this.ink.textContent = '';
    this.panel.style.display = this.note.style.display = 'none';
    // 上層元素有 transform 時 fixed 不是以視窗為準，量出偏移量再扣掉
    const o = this.host.getBoundingClientRect();
    this.at = (el, x, y) => {
      el.style.left = x - o.left + 'px';
      el.style.top = y - o.top + 'px';
    };
    this._drawBadge(m);
    this._placeBadge(target);
    if (!v.preedit && !v.candidates && !this.hint) return;

    const ink = this._ink(target, v, m);
    const base = ink.line;
    if (v.candidates) this._window(v, m, ink);
    if (this.hint) {
      this.note.textContent = this.hint;
      this.note.style.display = 'block';
      const n = this.note.getBoundingClientRect();
      const { x, y } = this._beside(base, n);
      const p = this.panel.getBoundingClientRect();
      // 候選字視窗已經佔用那一側時，提示放在另一側
      const clash = v.candidates && y < p.bottom && y + n.height > p.top;
      this.at(this.note, x, clash ? (p.top >= base.bottom ? base.top - n.height - GAP : base.bottom + GAP) : y);
    }
  }

  /** 顯示組字內容，回傳 {line：候選字視窗要貼著的字或行, font} */
  _ink(target, v, m) {
    const anchor = v.anchor === undefined || v.anchor === null ? v.preedit.length : v.anchor;
    const art = m.inline ? draw(this.ink, target, v) : null;
    if (art) art.put(this.at);
    if (art && !art.shown()) art.layer.remove();
    else if (art) {
      if (!v.preedit) art.layer.style.visibility = 'hidden'; // 只是要知道游標在哪裡
      this._blink(art.p.beam);
      const r = charRect(art.p, anchor);
      return { line: { left: r.left, top: r.top - 1, bottom: r.bottom + 2, right: r.right } };
    }
    // 網頁終端機、量不到游標或設定關閉時：自己的組字框
    const host = this._visible(target);
    const c = (host.small && colorsBehind(target, host.r)) || this.c;
    if (!v.preedit) return { line: { left: host.r.left, right: host.r.left, top: host.r.top, bottom: host.small ? host.r.bottom : host.r.top } };
    const size = host.small && host.r.height >= 12 ? Math.min(m.fontSize, host.r.height * 0.8) : m.fontSize;
    const box = make('div', {
      position: 'absolute', boxSizing: 'border-box', width: 'max-content', maxWidth: '90vw', fontFamily: FONT, fontSize: size + 'px',
      lineHeight: host.small ? Math.max(host.r.height, size * 1.2) + 'px' : '1.5', whiteSpace: 'pre-wrap', wordBreak: 'break-all',
      background: c.bg, color: c.fg, ...(host.small ? {} : { border: '1px solid ' + c.line, borderRadius: '4px', padding: '2px 8px' }),
    });
    const p = preedit(v, c.fg);
    box.append(p.wrap);
    this.ink.append(box);
    const b = box.getBoundingClientRect();
    const vw = this._vw();
    const x = Math.max(4, Math.min(host.r.left, vw - b.width - 4));
    let y = host.r.top;
    if (!host.small) {
      y = host.r.top - b.height - 6;
      if (y < 4) y = host.r.bottom + 6;
      if (y + b.height > window.innerHeight - 4) y = Math.max(4, Math.min(host.r.bottom, window.innerHeight) - b.height - 40);
    }
    this.at(box, x, y);
    this._blink(p.beam);
    const r = charRect(p, anchor);
    const f = box.getBoundingClientRect();
    return { line: { left: r.left, right: r.right, top: host.small ? r.top - 1 : f.top, bottom: host.small ? r.bottom + 1 : f.bottom } };
  }

  _blink(beam) {
    if (beam.animate) beam.animate([{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], { duration: 1060, iterations: Infinity });
  }

  _vw() {
    return document.documentElement.clientWidth || window.innerWidth;
  }

  /**
   * 組字框要對齊的位置。網頁終端機（xterm.js）的輸入框很小，但會跟著游標移動：看得到就直接對齊它（small）；
   * 藏在畫面外時改用看得到的上層元素。
   */
  _visible(target) {
    const vw = this._vw();
    const vh = window.innerHeight;
    for (let n = target; n; n = n.parentElement || (n.getRootNode() || {}).host) {
      const b = n.getBoundingClientRect();
      const small = n === target && (b.width < 40 || b.height < 12);
      const big = n === target ? b.width >= 1 && b.height >= 1 : b.width >= 40 && b.height >= 12;
      if (big && b.right > 0 && b.bottom > 0 && b.left < vw && b.top < vh) return { r: b, small };
    }
    return { r: target.getBoundingClientRect(), small: false };
  }

  /** 尺寸為 box 的視窗貼著 line 擺放：優先放下面，放不下時放上面 */
  _beside(line, box) {
    const vw = this._vw();
    const vh = window.innerHeight;
    let x = Math.max(4, Math.min(line.left, vw - box.width - 4));
    let y = line.bottom + GAP;
    if (y + box.height > vh - 4) {
      y = line.top - box.height - GAP;
      if (y < 4) {
        // 上下都放不下：靠邊並移到字的右邊（右邊沒位置則左邊），不要遮住正在打的字
        y = Math.max(4, vh - box.height - 4);
        const right = line.right + 8;
        x = right + box.width <= vw - 4 ? right : Math.max(4, line.left - box.width - 8);
      }
    }
    return { x, y };
  }

  _window(v, m, ink) {
    const { panel, c } = this;
    Object.assign(panel.style, {
      display: 'block', fontSize: m.fontSize + 'px', background: c.bg, color: c.fg, border: '1px solid ' + c.line,
      maxWidth: this._vw() - 8 + 'px',
    });
    panel.textContent = '';
    panel.append(...this._list(v.candidates, false));
    let box = panel.getBoundingClientRect();
    if (box.height > window.innerHeight - 8) {
      // 視窗太矮（例如很小的 iframe）：改成橫排
      panel.textContent = '';
      panel.append(...this._list(v.candidates, true));
      box = panel.getBoundingClientRect();
    }
    const { x, y } = this._beside(ink.line, box);
    this.at(panel, x, y);
  }

  /** 候選字清單與底部的列；flat 為橫排 */
  _list(cand, flat) {
    const { c } = this;
    const assoc = cand.kind === 'assoc';
    const columns = cand.columns || [{ base: cand.base, items: cand.items, active: true }];
    const body = make('div', { display: 'flex', flexWrap: flat ? 'wrap' : 'nowrap', overflow: 'hidden' });
    body.dataset.role = 'candidates';
    for (const col of columns) {
      const box = make('div', {
        display: flat ? 'flex' : 'block', flexWrap: 'wrap', minWidth: flat || columns.length > 1 ? '0' : '6.5em', flex: columns.length > 1 ? '0 0 auto' : '1',
      });
      col.items.forEach((text, i) => {
        const on = col.active && i === cand.highlight && !assoc;
        const item = make('div', {
          display: 'flex', alignItems: 'baseline', padding: flat ? '1px 8px' : '1px 14px 1px 10px', cursor: 'pointer',
          background: on ? c.hi : 'transparent', color: on ? c.hiFg : c.fg,
        });
        item.dataset.action = 'pick';
        item.dataset.value = String(col.base + i);
        // 展開時只有反白那一欄可以用數字鍵選，所以只有那一欄有編號
        item.append(
          make('span', { fontSize: '.72em', width: '1.6em', flex: 'none', color: on ? c.hiFg : c.dim, visibility: col.active ? 'visible' : 'hidden' }, String(i + 1)),
          make('span', {}, text)
        );
        box.append(item);
      });
      body.append(box);
    }
    const foot = make('div', {
      display: 'flex', alignItems: 'center', gap: '2px', minHeight: '22px', padding: '0 4px 0 8px', fontSize: '13px',
      color: c.dim, background: c.foot, borderTop: '1px solid ' + c.line,
    });
    const btn = (text, action, title) => {
      const b = make('span', { cursor: 'pointer', padding: '0 6px' }, text);
      b.dataset.action = action;
      b.title = title;
      return b;
    };
    if (assoc) foot.append(make('span', {}, 'Shift + 數字鍵'));
    if (cand.pageCount > 1) {
      foot.append(btn('◀', 'prev', '上一頁'), make('span', {}, `${cand.page + 1}/${cand.pageCount}`), btn('▶', 'next', '下一頁（空白鍵）'));
    }
    if (!assoc) {
      const b = btn('', 'expand', cand.columns ? '收合' : '展開（Tab 或 →）');
      Object.assign(b.style, { marginLeft: 'auto', padding: '0 4px', lineHeight: '1' });
      b.append(make('span', {
        display: 'inline-block', border: '1px solid ' + c.dim, borderRadius: '2px', padding: '0 3px', fontSize: '10px', lineHeight: '12px', pointerEvents: 'none',
      }, cand.columns ? '←' : '→'));
      foot.append(b);
    }
    return [body, foot];
  }

  _drawBadge(m) {
    const { c } = this;
    this.badge.textContent = '';
    Object.assign(this.badge.style, {
      display: m.showBadge ? 'flex' : 'none', background: c.bg, color: c.fg, border: '1px solid ' + c.line,
    });
    if (!m.showBadge) return;
    const seg = (text, action, title, style) => {
      const b = make('span', { padding: '0 7px', borderLeft: '1px solid ' + c.line, ...style }, text);
      b.dataset.action = action;
      b.title = title;
      this.badge.append(b);
    };
    seg(m.chinese ? '中' : '英', 'toggle', '切換中／英', {
      borderLeft: 'none', color: '#fff', background: m.chinese ? c.on : '#6b7280',
    });
    seg(m.label, 'cycle', '切換輸入法', m.chinese ? {} : { color: c.dim });
    seg(m.fullWidth ? '全' : '半', 'width', '切換全形／半形', {});
    seg('⚙', 'options', '設定', {});
  }

  _placeBadge(target) {
    if (this.badge.style.display === 'none') return;
    const { r } = this._visible(target);
    const b = this.badge.getBoundingClientRect();
    const x = this._vw() - b.width - 12;
    let y = window.innerHeight - b.height - 12;
    // 視窗較窄時右下角可能就是輸入框或旁邊的送出按鈕：改放在輸入框上方
    if (x < r.right + 90 && y < r.bottom + 60 && r.top - b.height - 6 > 4) y = Math.min(y, r.top - b.height - 22);
    this.at(this.badge, x, y);
  }

  /** 捲動、改變大小或網頁搬動輸入框後重新擺放；位置沒變時不重畫（游標才會正常閃爍） */
  place(target, force) {
    if (!this.host || !this.last || this.last[0] !== target) return;
    if (force || signature(target) !== this.sig) this.render(...this.last);
  }
}

module.exports = { Overlay };
