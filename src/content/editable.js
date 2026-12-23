'use strict';
/** 找出可輸入的元素，以及把文字送進去 */

const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', '']);

const isField = (el) => el.localName === 'textarea' || el.localName === 'input';

/** el 是可以輸入中文的元素時回傳輸入區（contenteditable 回傳最外層），否則回傳 null */
function editableOf(el) {
  if (!el || el.nodeType !== 1) return null;
  if (isField(el)) {
    if (el.disabled || el.readOnly) return null;
    if (el.localName === 'input' && !TEXT_TYPES.has((el.getAttribute('type') || '').toLowerCase())) {
      // type 屬性無效時瀏覽器當成 text；password、number 等不處理
      return el.type === 'text' ? el : null;
    }
    return el;
  }
  const doc = el.ownerDocument;
  if (doc.designMode === 'on') return doc.body;
  if (!el.isContentEditable) return null;
  while (el.parentElement && el.parentElement.isContentEditable) el = el.parentElement;
  return el;
}

/** 目前焦點所在的元素（深入 open 的 shadow root） */
function deepActive() {
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/** 游標前一個字元（判斷 3.14 這類數字用） */
function charBefore(el) {
  try {
    if (isField(el)) return el.value.slice(0, el.selectionStart).slice(-1);
    const sel = document.getSelection();
    const n = sel.focusNode;
    return n && n.nodeType === 3 ? n.data.slice(0, sel.focusOffset).slice(-1) : '';
  } catch (_) {
    return '';
  }
}

/** 直接修改欄位內容並通知網頁（execCommand 無法使用時的備援） */
function setFieldText(el, text) {
  const s = el.selectionStart === null ? el.value.length : el.selectionStart;
  const e = el.selectionEnd === null ? s : el.selectionEnd;
  const proto = el.localName === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  if (el.selectionStart === null) {
    // type=email 沒有選取範圍：接在最後面（用原型的 setter，React 才會察覺變更）
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, el.value + text);
  } else el.setRangeText(text, s, e, 'end');
  el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text, bubbles: true, composed: true }));
}

/**
 * 在游標處輸入文字。主要使用 execCommand('insertText')：瀏覽器會產生與真正打字相同的
 * beforeinput／input 事件，React、ProseMirror、Lexical 等編輯器都能正確處理，也可以用 Ctrl+Z 復原。
 */
function insertText(el, text) {
  if (!text) return;
  let handled = false;
  const mark = () => (handled = true);
  window.addEventListener('beforeinput', mark, true);
  window.addEventListener('input', mark, true);
  try {
    if (document.execCommand('insertText', false, text)) handled = true;
  } catch (_) {
    /* 改用備援方式 */
  }
  window.removeEventListener('beforeinput', mark, true);
  window.removeEventListener('input', mark, true);
  if (handled) return; // 有事件就代表網頁已經收到，再輸入一次會重複
  if (isField(el)) {
    setFieldText(el, text);
    return;
  }
  const sel = document.getSelection();
  if (!sel || !sel.rangeCount || !el.contains(sel.focusNode)) return;
  const r = sel.getRangeAt(0);
  r.deleteContents();
  const node = document.createTextNode(text);
  r.insertNode(node);
  sel.collapse(node, text.length);
  el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text, bubbles: true, composed: true }));
}

/** 焦點已經離開 el 時，把還沒送出的文字補回原本的輸入框 */
function insertDetached(el, text) {
  if (!text || !el.isConnected) return;
  if (isField(el)) {
    setFieldText(el, text);
    return;
  }
  const now = deepActive();
  el.focus({ preventScroll: true });
  insertText(el, text);
  if (now && now !== el && now !== document.body && now.focus) now.focus({ preventScroll: true });
}

module.exports = { editableOf, deepActive, charBefore, insertText, insertDetached, isField };
