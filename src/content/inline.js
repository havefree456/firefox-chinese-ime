'use strict';
/**
 * 把組字內容畫在輸入框的游標處，看起來像直接打在裡面（與微軟注音相同），但不更動網頁的內容。
 *
 *  - textarea／input：照著原本的樣式重畫一份內容蓋在上面，組字內容插在游標處，後面的字會跟著往後移、換行
 *  - contenteditable（ProseMirror、Lexical 等）：只重畫游標所在那一行後面的部分
 *
 * 量不出位置、游標不在看得到的範圍內時，draw() 回傳 null 或 shown() 為 false，由呼叫端改用浮動的組字框。
 */
const { isField } = require('./editable');

const MAX_FIELD = 20000; // 內容更長時不重畫整個欄位，避免打字變慢
const MAX_TAIL = 2000;
const TEXT_STYLE = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontStretch', 'fontVariant', 'fontFeatureSettings', 'fontKerning',
  'letterSpacing', 'wordSpacing', 'textTransform', 'lineHeight', 'tabSize', 'wordBreak', 'overflowWrap', 'lineBreak',
  'direction', 'color',
];
const INLINE_TAGS = /^(b|strong|i|em|u|s|del|code|span|a|mark|sub|sup|small)$/;

const px = (v) => parseFloat(v) || 0;
const sheer = (color) => color === 'transparent' || /^rgba\(.*,\s*0\)$/.test(color);

function make(tag, style, text) {
  const el = document.createElement(tag);
  Object.assign(el.style, style);
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * 輸入框背後的底色：由內往外疊到第一個不透明的顏色。
 * 顏色可能是 oklch() 等格式，所以不自己計算，交給瀏覽器用多層背景合成。
 */
function backdrop(el) {
  const layers = [];
  let scheme = 'normal';
  for (let n = el; n; n = n.parentElement || (n.getRootNode() || {}).host) {
    const cs = getComputedStyle(n);
    if (n === el) scheme = cs.colorScheme;
    const c = cs.backgroundColor;
    if (sheer(c)) continue;
    layers.push(`linear-gradient(${c},${c})`);
    if (/^rgb\(/.test(c)) break;
  }
  return { backgroundImage: layers.join(',') || 'none', backgroundColor: 'Canvas', colorScheme: scheme };
}

/** 組字內容：虛線底線、游標；anchor 為候選字視窗要對齊的字 */
function preedit(v, caretColor) {
  const wrap = make('span', {});
  wrap.dataset.role = 'preedit';
  const caret = v.caret === null || v.caret === undefined ? v.preedit.length : v.caret;
  const line = {
    textDecoration: 'underline dashed 1px currentColor', textUnderlineOffset: '0.2em', textDecorationSkipInk: 'none',
  };
  const bar = make('span', {
    display: 'inline-block', width: '0', height: '1em', verticalAlign: '-0.12em', position: 'relative', textIndent: '0',
  });
  const beam = make('span', { position: 'absolute', left: '0', top: '0', width: '1px', height: '100%', background: caretColor });
  bar.append(beam);
  const before = make('span', line, v.preedit.slice(0, caret));
  const after = make('span', line, v.preedit.slice(caret));
  wrap.append(before, bar, after);
  return { wrap, bar, beam, before, after, caret };
}

/** 組字內容中第 at 個字元在畫面上的位置 */
function charRect(p, at) {
  let node = p.before.firstChild;
  let k = at;
  if (at >= p.caret) {
    node = p.after.firstChild;
    k = at - p.caret;
  }
  if (node && node.nodeType === 3 && k < node.length) {
    const r = document.createRange();
    r.setStart(node, k);
    r.setEnd(node, Math.min(node.length, k + (node.data.codePointAt(k) > 0xffff ? 2 : 1)));
    const rects = r.getClientRects();
    if (rects.length) return rects[rects.length - 1];
  }
  return p.bar.getBoundingClientRect();
}

/** el 在畫面上看得到的範圍（扣掉被上層捲動區域遮住的部分） */
function visibleBox(el) {
  const box = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  let skip = false; // 絕對定位的元素不受 position: static 的上層元素裁切
  for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement || (n.getRootNode() || {}).host) {
    const cs = getComputedStyle(n);
    if (skip && cs.position === 'static') continue;
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
      const r = n.getBoundingClientRect();
      box.left = Math.max(box.left, r.left);
      box.top = Math.max(box.top, r.top);
      box.right = Math.min(box.right, r.right);
      box.bottom = Math.min(box.bottom, r.bottom);
    }
    if (cs.position === 'fixed') break;
    skip = cs.position === 'absolute';
  }
  return box;
}

/** 游標（直線）是否在範圍內 */
function inside(r, box) {
  const y = r.top + r.height / 2;
  return r.left >= box.left - 2 && r.left <= box.right + 2 && y >= box.top && y <= box.bottom;
}

function textStyle(cs) {
  const s = {};
  for (const k of TEXT_STYLE) s[k] = cs[k];
  return s;
}

const caretColorOf = (cs) => (!cs.caretColor || cs.caretColor === 'auto' || sheer(cs.caretColor) ? cs.color : cs.caretColor);

/** 文字看不見（例如另外用一層畫出內容的編輯器）或直書時，不能照著重畫 */
function readable(el, cs) {
  if (sheer(cs.color) || sheer(cs.webkitTextFillColor || '') || !cs.writingMode.startsWith('horizontal')) return false;
  for (let n = el; n; n = n.parentElement) if (px(getComputedStyle(n).opacity) < 0.3) return false;
  return true;
}

function drawField(root, el, v) {
  const r = el.getBoundingClientRect();
  const single = el.localName === 'input';
  const cs = getComputedStyle(el);
  if (el.clientWidth < 30 || el.clientHeight < 12 || !readable(el, cs)) return null;
  const { value } = el;
  if (value.length > MAX_FIELD) return null;
  const start = el.selectionStart === null ? value.length : el.selectionStart; // type=email 沒有選取範圍
  const end = el.selectionEnd === null ? start : el.selectionEnd;
  const scale = el.offsetWidth ? r.width / el.offsetWidth : 1;

  // 框線以內的範圍。Firefox 的單行欄位，clientLeft、clientWidth 等不含內距，所以改用框線寬度計算
  const inner = single ? {
    x: px(cs.borderLeftWidth), y: px(cs.borderTopWidth),
    w: el.offsetWidth - px(cs.borderLeftWidth) - px(cs.borderRightWidth), h: el.offsetHeight - px(cs.borderTopWidth) - px(cs.borderBottomWidth),
  } : { x: el.clientLeft, y: el.clientTop, w: el.clientWidth, h: el.clientHeight };
  const clip = make('div', {
    position: 'absolute', overflow: 'hidden', width: inner.w + 'px', height: inner.h + 'px',
    transformOrigin: '0 0', transform: Math.abs(scale - 1) > 0.01 ? `scale(${scale})` : 'none',
    borderRadius: cs.borderRadius, ...backdrop(el),
  });
  const flow = make('div', {
    ...textStyle(cs), position: 'absolute', left: '0', top: '0', boxSizing: 'border-box',
    paddingRight: cs.paddingRight, paddingLeft: cs.paddingLeft, textAlign: cs.textAlign, textIndent: cs.textIndent,
    ...(single
      ? { width: 'max-content', minWidth: '100%', whiteSpace: 'pre' }
      : { width: '100%', whiteSpace: cs.whiteSpace, paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom }),
  });
  const p = preedit(v, caretColorOf(cs));
  flow.append(make('span', {}, value.slice(0, start)), p.wrap, make('span', {}, value.slice(end)));
  clip.append(flow);
  root.append(clip);
  return {
    p, cs, layer: clip,
    put(at) {
      at(clip, r.left + inner.x * scale, r.top + inner.y * scale);
      // 從原本的捲動位置開始，捲到看得見游標為止（與真正打字時相同）
      const box = clip.getBoundingClientRect();
      const c = p.bar.getBoundingClientRect();
      const reveal = (scroll, from, to, size, padStart, padEnd) => Math.max(0, Math.min(Math.max(scroll, to - size + padEnd), from - padStart));
      if (single) {
        const x = (c.left - box.left) / scale;
        flow.style.left = -reveal(el.scrollLeft, x, x + 2, inner.w, px(cs.paddingLeft), px(cs.paddingRight)) + 'px';
        // 單行欄位的文字垂直置中
        const top = px(cs.paddingTop);
        flow.style.top = top + (inner.h - top - px(cs.paddingBottom) - flow.offsetHeight) / 2 + 'px';
      } else {
        flow.style.left = -el.scrollLeft + 'px';
        flow.style.top = -reveal(el.scrollTop, (c.top - box.top) / scale, (c.bottom - box.top) / scale, inner.h, px(cs.paddingTop), px(cs.paddingBottom)) + 'px';
      }
    },
    shown: () => inside(p.bar.getBoundingClientRect(), visibleBox(el)),
  };
}

/** 游標在 contenteditable 中的位置 */
function caretRect(range, el, cs) {
  const rects = range.getClientRects();
  if (rects.length) return rects[rects.length - 1];
  const node = range.startContainer;
  if (node.nodeType === 1) {
    const next = node.childNodes[range.startOffset];
    const prev = node.childNodes[range.startOffset - 1];
    if (prev && prev.nodeType === 1 && prev.localName !== 'br') {
      const b = prev.getBoundingClientRect();
      if (b.height) return { left: b.right, top: b.top, height: b.height };
    }
    if (next && next.nodeType === 1) {
      const b = next.getBoundingClientRect();
      if (b.height) return { left: b.left, top: b.top, height: b.height };
    }
  }
  // 空的段落：從內容區左上角開始
  const b = el.getBoundingClientRect();
  const lh = px(cs.lineHeight) || px(cs.fontSize) * 1.2;
  return b.height ? { left: b.left + px(cs.borderLeftWidth) + px(cs.paddingLeft), top: b.top + px(cs.borderTopWidth) + px(cs.paddingTop), height: lh } : null;
}

/** 重畫游標後面、同一段落的文字（保留粗體、顏色等樣式）；含有圖片、換行等無法重畫的內容時回傳 null */
function tailOf(range, block) {
  const tail = document.createRange();
  tail.setStart(range.endContainer, range.endOffset);
  tail.setEnd(block, block.childNodes.length);
  const nodes = [...tail.cloneContents().querySelectorAll('*')];
  const plain = nodes.every((n, i) => INLINE_TAGS.test(n.localName) || (n.localName === 'br' && i === nodes.length - 1));
  if (!plain || tail.toString().length > MAX_TAIL) return null;
  const out = [];
  const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let n = texts.nextNode(); n; n = texts.nextNode()) {
    const data = tail.intersectsNode(n) ? n.data.slice(n === tail.startContainer ? tail.startOffset : 0) : '';
    if (!data) continue;
    const span = make('span', { ...textStyle(getComputedStyle(n.parentElement)), lineHeight: 'inherit' }, data);
    for (let el = n.parentElement; el !== block; el = el.parentElement) {
      const c = getComputedStyle(el).backgroundColor;
      if (sheer(c)) continue;
      span.style.backgroundColor = c;
      break;
    }
    out.push(span);
  }
  return out;
}

function drawRich(root, target, v) {
  const sel = document.getSelection();
  if (!sel || !sel.rangeCount || !target.contains(sel.focusNode)) return null;
  const range = sel.getRangeAt(0).cloneRange();
  const node = range.startContainer;
  let el = node.nodeType === 1 ? node : node.parentElement;
  // 游標停在編輯區本身時，樣式與位置以裡面的段落為準
  if (node.nodeType === 1) {
    const child = node.childNodes[range.startOffset] || node.childNodes[range.startOffset - 1];
    if (child && child.nodeType === 1 && getComputedStyle(child).display === 'block') el = child;
  }
  const cs = getComputedStyle(el);
  const t = target.getBoundingClientRect();
  if (t.width < 30 || t.height < 12 || !readable(el, cs)) return null;
  const start = range.cloneRange();
  start.collapse(true);
  const at0 = caretRect(start, el, cs);
  const view = visibleBox(el);
  if (!at0 || !inside(at0, view)) return null; // 游標被捲到看不見的地方

  let block = el;
  while (block !== target && /^(inline|contents)/.test(getComputedStyle(block).display)) block = block.parentElement;
  const bs = getComputedStyle(block);
  const b = block.getBoundingClientRect();
  const left = b.left + px(bs.borderLeftWidth) + px(bs.paddingLeft);
  const right = b.right - px(bs.borderRightWidth) - px(bs.paddingRight);
  const lh = px(cs.lineHeight) || at0.height;
  const top = at0.top + at0.height / 2 - lh / 2;
  if (right - left < 20 || at0.left < left - 2 || at0.left > right + 2) return null;

  const empty = !target.textContent.trim();
  const tail = empty ? [] : tailOf(range, block);
  const bg = backdrop(el);
  const layer = make('div', { position: 'absolute' });
  // 蓋住原本的游標、提示文字與後面的字
  const cover = (x, y, w, h) => w > 0 && h > 0 && layer.append(make('div', {
    ...bg, position: 'absolute', left: x - left + 'px', top: y - top + 'px', width: w + 'px', height: h + 'px',
  }));
  if (tail !== null) {
    cover(at0.left, top, right - at0.left, lh);
    const bottom = Math.min(view.bottom, empty ? t.bottom : b.bottom - px(bs.paddingBottom));
    cover(left, top + lh, right - left, bottom - top - lh);
  }
  const flow = make('div', {
    ...textStyle(cs), lineHeight: lh + 'px', position: 'absolute', left: '0', top: '0', width: right - left + 'px',
    textIndent: at0.left - left + 'px', textAlign: 'left',
    whiteSpace: /^(pre|break)/.test(cs.whiteSpace) ? cs.whiteSpace : 'pre-wrap', overflowWrap: 'anywhere',
  });
  const p = preedit(v, caretColorOf(cs));
  Object.assign(p.wrap.style, bg);
  flow.append(p.wrap);
  if (tail) {
    const rest = make('span', bg);
    rest.append(...tail);
    flow.append(rest);
  }
  layer.append(flow);
  root.append(layer);
  // 換行後超出編輯器的部分也鋪上底色，不和下面的內容疊在一起
  cover(left, top + lh, right - left, flow.offsetHeight - lh);
  layer.append(flow);
  return {
    p, cs, layer,
    put: (at) => at(layer, left, top),
    // 換行後可以超出編輯器（真正送出時編輯器會變高），但不能超出畫面
    shown: () => inside(p.bar.getBoundingClientRect(), { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }),
  };
}

/**
 * 在 root 中畫出組字內容。回傳 {put, shown, p, cs, layer}，放不進輸入框時回傳 null。
 * put(at)：依 at(元素, x, y) 擺到定位；之後才能用 charRect 量字的位置，用 shown() 確認看得到。
 */
function draw(root, target, v) {
  try {
    return isField(target) ? drawField(root, target, v) : drawRich(root, target, v);
  } catch (err) {
    console.error('[中文輸入法] 無法在游標處顯示組字內容', err);
    return null;
  }
}

/** 輸入框或游標移動時會改變的值，用來判斷是否需要重畫 */
function signature(target) {
  const r = target.getBoundingClientRect();
  const s = [r.left, r.top, r.width, r.height, target.scrollTop, target.scrollLeft];
  if (isField(target)) s.push(target.value.length, target.selectionStart);
  else {
    const sel = document.getSelection();
    const el = sel && sel.focusNode && (sel.focusNode.nodeType === 1 ? sel.focusNode : sel.focusNode.parentElement);
    if (el) s.push(el.getBoundingClientRect().top, el.getBoundingClientRect().left, sel.focusOffset);
  }
  return s.map((n) => (typeof n === 'number' ? Math.round(n) : n)).join();
}

module.exports = { draw, preedit, charRect, signature, make };
