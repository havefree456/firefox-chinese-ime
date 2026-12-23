'use strict';
/**
 * 組字區、候選字與模式標籤。放在自己的 shadow root 裡，不會更動網頁編輯器的內容。
 * 樣式全部以 element.style 設定：網頁的 CSP 可能禁止 <style>，但不會限制這種方式。
 */
const { isField } = require('./editable');

const C = { bg: '#ffffff', fg: '#1f2937', dim: '#6b7280', line: '#d1d5db', accent: '#c2410c', hi: '#fde7d9' };
const FONT = '"Noto Sans CJK TC","Noto Sans TC","WenQuanYi Micro Hei","AR PL UMing TW","Droid Sans Fallback",sans-serif';

function box(tag, style, text) {
  const el = document.createElement(tag);
  Object.assign(el.style, style);
  if (text !== undefined) el.textContent = text;
  return el;
}

class Overlay {
  constructor() {
    this.host = null;
    this.hint = '';
    this.hintTimer = null;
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
      this.panel = box('div', {
        position: 'absolute', display: 'none', pointerEvents: 'auto', boxSizing: 'border-box', width: 'max-content',
        background: C.bg, color: C.fg, border: '1px solid ' + C.line, borderRadius: '8px',
        boxShadow: '0 4px 16px rgba(0,0,0,.25)', padding: '6px 10px', fontFamily: FONT,
        lineHeight: '1.5', whiteSpace: 'nowrap', userSelect: 'none', cursor: 'default',
      });
      this.badge = box('div', {
        position: 'absolute', display: 'none', width: 'max-content', pointerEvents: 'auto', background: C.bg, color: C.fg,
        border: '1px solid ' + C.line, borderRadius: '6px', overflow: 'hidden', fontFamily: FONT,
        fontSize: '13px', lineHeight: '22px', whiteSpace: 'nowrap', userSelect: 'none', cursor: 'pointer', opacity: '.92',
      });
      this.root.append(this.panel, this.badge);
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
    if (!this.host) return;
    this.panel.style.display = 'none';
    this.badge.style.display = 'none';
  }

  remove() {
    if (this.host) this.host.remove();
  }

  /** 短暫顯示提示訊息 */
  flash(text, redraw) {
    clearTimeout(this.hintTimer);
    this.hint = text;
    this.hintTimer = setTimeout(() => {
      this.hint = '';
      redraw();
    }, 1600);
  }

  /**
   * v：{preedit, caret, candidates}；m：{chinese, label, fullWidth, showBadge, fontSize}
   */
  render(target, v, m) {
    this._ensure(target);
    const show = v.preedit || v.candidates || this.hint;
    this.panel.textContent = '';
    if (show) {
      this.panel.style.fontSize = m.fontSize + 'px';
      if (v.preedit) this.panel.append(this._preedit(v));
      if (v.candidates) this.panel.append(this._candidates(v.candidates, m));
      if (this.hint) this.panel.append(box('div', { fontSize: '13px', color: C.accent }, this.hint));
    }
    this.panel.style.display = show ? 'block' : 'none';
    this._drawBadge(m);
    this.place(target);
  }

  _preedit(v) {
    const line = box('div', { whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxWidth: '36em' });
    const caret = v.caret === null || v.caret === undefined ? v.preedit.length : v.caret;
    const ul = { borderBottom: '1px dashed ' + C.fg };
    line.append(
      box('span', ul, v.preedit.slice(0, caret)),
      box('span', { borderLeft: '2px solid ' + C.accent, margin: '0 1px' }),
      box('span', ul, v.preedit.slice(caret))
    );
    line.dataset.role = 'preedit';
    return line;
  }

  _candidates(c, m) {
    const wrap = box('div', { borderTop: '1px solid ' + C.line, marginTop: '4px', paddingTop: '4px' });
    wrap.dataset.role = 'candidates';
    const rows = c.rows || [c.items];
    rows.forEach((row, r) => {
      const line = box('div', { display: 'flex', flexWrap: 'wrap', maxWidth: '40em' });
      row.forEach((text, i) => {
        const on = r === 0 && i === c.highlight;
        const item = box('span', {
          padding: '0 7px', borderRadius: '4px', cursor: 'pointer', background: on ? C.hi : 'transparent',
        });
        item.dataset.action = 'pick';
        item.dataset.value = String(c.base + r * c.pageSize + i);
        if (r === 0) {
          const label = (c.kind === 'assoc' ? '⇧' : '') + (i + 1);
          item.append(box('span', { fontSize: '.7em', color: on ? C.accent : C.dim, marginRight: '3px' }, label));
        }
        item.append(box('span', {}, text));
        line.append(item);
      });
      wrap.append(line);
    });
    if (c.pageCount > 1) {
      const nav = box('div', { fontSize: '12px', color: C.dim, display: 'flex', gap: '4px' });
      const btn = (t, action) => {
        const b = box('span', { cursor: 'pointer', padding: '0 8px' }, t);
        b.dataset.action = action;
        return b;
      };
      nav.append(btn('◀', 'prev'), box('span', {}, `${c.page + 1}/${c.pageCount}`), btn('▶', 'next'));
      wrap.append(nav);
    }
    return wrap;
  }

  _drawBadge(m) {
    this.badge.textContent = '';
    this.badge.style.display = m.showBadge ? 'flex' : 'none';
    if (!m.showBadge) return;
    const seg = (text, action, title, style) => {
      const b = box('span', { padding: '0 7px', borderLeft: '1px solid ' + C.line, ...style }, text);
      b.dataset.action = action;
      b.title = title;
      this.badge.append(b);
    };
    seg(m.chinese ? '中' : '英', 'toggle', '切換中／英', {
      borderLeft: 'none', color: '#fff', background: m.chinese ? C.accent : C.dim,
    });
    seg(m.label, 'cycle', '切換輸入法', m.chinese ? {} : { color: C.dim });
    seg(m.fullWidth ? '全' : '半', 'width', '切換全形／半形', {});
    seg('⚙', 'options', '設定', {});
  }

  /** 依輸入框位置擺放：優先放在輸入框上方，不遮住正在打的字 */
  place(target) {
    if (!this.host || !target) return;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight;
    // 上層元素有 transform 時 fixed 不是以視窗為準，量出偏移量再扣掉
    const o = this.host.getBoundingClientRect();
    const put = (el, x, y) => {
      el.style.left = Math.round(x - o.left) + 'px';
      el.style.top = Math.round(y - o.top) + 'px';
    };
    // 網頁終端機（xterm.js）的輸入框很小，但會跟著游標移動：看得到就直接對齊它；
    // 藏在畫面外時改用看得到的上層元素
    let r = target.getBoundingClientRect();
    for (let n = target; n; n = n.parentElement || (n.getRootNode() || {}).host) {
      const b = n.getBoundingClientRect();
      const big = n === target ? b.width >= 1 && b.height >= 1 : b.width >= 40 && b.height >= 12;
      if (big && b.right > 0 && b.bottom > 0 && b.left < vw && b.top < vh) {
        r = b;
        break;
      }
    }
    const gap = 6;
    if (this.badge.style.display !== 'none') {
      const b = this.badge.getBoundingClientRect();
      const x = vw - b.width - 12;
      let y = vh - b.height - 12;
      // 視窗較窄時右下角可能就是輸入框或旁邊的送出按鈕：改放在輸入框上方
      if (x < r.right + 90 && y < r.bottom + 60 && r.top - b.height - gap > 4) y = Math.min(y, r.top - b.height - gap - 16);
      put(this.badge, x, y);
    }
    if (this.panel.style.display === 'none') return;
    this.panel.style.maxWidth = vw - 16 + 'px';
    const p = this.panel.getBoundingClientRect();
    const x = Math.max(8, Math.min(r.left, vw - p.width - 8));
    let y = r.top - p.height - gap;
    if (y < 4) y = r.bottom + gap;
    if (y + p.height > vh - 4) y = Math.max(4, Math.min(r.bottom, vh) - p.height - 40); // 幾乎佔滿畫面的輸入區：貼在底部
    put(this.panel, x, y);
  }
}

module.exports = { Overlay };
