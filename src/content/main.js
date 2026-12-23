'use strict';
/* global browser, IME_DEFAULTS */
/**
 * 內容腳本主程式：攔截鍵盤事件、管理組字狀態。
 *
 * 組字中的文字只顯示在自己的浮動視窗，按 Enter 才一次放進網頁的輸入框，
 * 所以不會干擾網頁編輯器；組字中的 Enter 也不會傳給網頁，不會把訊息送出去。
 */
const { Engine, LABELS } = require('./engine');
const { TapDetector } = require('./taps');
const { Overlay } = require('./overlay');
const { editableOf, deepActive, charBefore, insertText, insertDetached } = require('./editable');
const { UserModel } = require('../engine/dictionary');
const { ctrlSymbol, fullWidthText } = require('../engine/punctuation');
const { SpecialInput } = require('../engine/special');

const KEYS = {
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Enter: 'Enter', Escape: 'Escape', Backspace: 'Backspace', Delete: 'Delete', Tab: 'Tab',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
};
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'OS', 'Hyper', 'Super', 'Fn']);
const send = (msg) => browser.runtime.sendMessage(msg);

class SharedUser extends UserModel {
  pick(key, text) {
    if (!this.enabled) return;
    super.pick(key, text);
    send({ type: 'learn', key, text }).catch(() => {});
  }
}

class Ime {
  constructor() {
    this.state = { ...IME_DEFAULTS.state };
    this.settings = { ...IME_DEFAULTS.settings };
    this.engine = new Engine();
    this.user = new SharedUser();
    this.special = new SpecialInput((code) => this.engine.big5(code));
    this.overlay = new Overlay();
    this.scheme = null;
    this.schemeId = null;
    this.loading = null; // 正在載入的輸入法
    this.queue = []; // 載入期間打的鍵
    this.target = null;
    this.swallowed = new Map(); // 已攔截 keydown 的按鍵 → 時間：對應的 keyup 也不傳給網頁
    this.released = { code: '', time: 0 }; // 最近放開的已攔截按鍵
    this.taps = new TapDetector({
      onTap: (key) => key === 'Shift' && this.settings.shiftToggle === 'single' && this.toggle(),
      onDouble: (key) => {
        if (key === 'Shift' && this.settings.shiftToggle !== 'off') this.toggle();
        else if (key === 'Control' && this.settings.doubleCtrl) this.cycle();
      },
    });
    this.redraw = () => this.render();
  }

  get composing() {
    return this.special.active || !!(this.scheme && this.scheme.isComposing());
  }

  get enabled() {
    const host = location.hostname;
    return !this.settings.disabledSites.some((s) => host === s || host.endsWith('.' + s));
  }

  // ---- 設定與狀態 ----------------------------------------------------------
  async start() {
    this.listen();
    const saved = await browser.storage.local.get(['state', 'settings']);
    browser.storage.onChanged.addListener((c, area) => {
      if (area !== 'local') return;
      if (c.settings) this.applySettings(c.settings.newValue);
      if (c.state) this.applyState(c.state.newValue);
    });
    browser.runtime.onMessage.addListener((msg) => {
      if (msg.type === 'learn') UserModel.prototype.pick.call(this.user, msg.key, msg.text);
      if (msg.type === 'clearUser') this.user.data = {};
    });
    this.applySettings(saved.settings);
    this.applyState(saved.state);
    this.focus(deepActive());
  }

  applySettings(s) {
    this.settings = { ...IME_DEFAULTS.settings, ...s };
    this.user.enabled = this.settings.learning;
    if (this.scheme) Object.assign(this.scheme.options, this.options());
    this.render();
  }

  options() {
    const { pageSize, maxSyllables, associated, chinesePunct } = this.settings;
    return { pageSize, maxSyllables, associated, chinesePunct, width: (t) => (this.state.fullWidth ? fullWidthText(t) : t) };
  }

  setState(change) {
    const next = { ...this.state, ...change };
    this.applyState(next);
    browser.storage.local.set({ state: next }).catch(() => {});
  }

  applyState(s) {
    const old = this.state;
    this.state = { ...IME_DEFAULTS.state, ...s };
    if (!LABELS[this.state.scheme]) this.state.scheme = 'zhuyin';
    if (old.chinese && !this.state.chinese) {
      // 切換成英文：沒打完的注音刪除，組好的字留在組字區
      this.special.cancel();
      if (this.scheme) this.scheme.leaveChinese();
    }
    if (old.scheme !== this.state.scheme && this.composing) this.flush();
    this.prepare();
    this.render();
  }

  toggle() {
    this.setState({ chinese: !this.state.chinese });
    this.say();
  }

  /** 切換輸入法；英文模式時先切回中文 */
  cycle() {
    const list = this.settings.schemes.length ? this.settings.schemes : IME_DEFAULTS.settings.schemes;
    const i = list.indexOf(this.state.scheme);
    this.setState({ chinese: true, scheme: this.state.chinese || i < 0 ? list[(i + 1) % list.length] : this.state.scheme });
    this.say();
  }

  toggleWidth() {
    this.setState({ fullWidth: !this.state.fullWidth });
    this.say();
  }

  say() {
    const s = this.state;
    this.bell((s.chinese ? '中·' + LABELS[s.scheme] : '英') + (s.fullWidth ? '·全形' : ''));
  }

  bell(text) {
    this.overlay.flash(text, this.redraw);
    this.render();
  }

  // ---- 詞庫 ----------------------------------------------------------------
  /** 中文模式且焦點在輸入框時才載入詞庫，其他頁面不佔記憶體 */
  prepare() {
    const id = this.state.scheme;
    if (!this.state.chinese || !this.target || this.schemeId === id || this.loading === id) return;
    this.loading = id;
    send({ type: 'load', scheme: id, have: this.engine.files })
      .then((r) => {
        this.engine.add(r.files);
        this.user.data = r.user;
        if (this.loading !== id) return;
        this.loading = null;
        this.scheme = this.engine.create(id, this.user, this.options());
        this.schemeId = id;
        const queue = this.queue;
        this.queue = [];
        for (const input of queue) this.feed(input);
        this.render();
      })
      .catch((err) => {
        if (this.loading === id) this.loading = null;
        this.queue = [];
        console.error('[中文輸入法]', err);
        this.bell('詞庫載入失敗，請重新整理網頁');
      });
  }

  // ---- 組字 ----------------------------------------------------------------
  /** 把輸入交給輸入法，回傳 true 表示按鍵還要交給網頁 */
  feed(input) {
    let r;
    if (this.special.active) {
      r = this.special.handle(input);
      // 組字區有內容時依序放進去，否則直接輸入
      if (r.commit && this.scheme.isComposing()) r = this.scheme.insertLiteral(r.commit);
    } else if (input.kind === 'symbol') r = this.scheme.insertLiteral(input.ch);
    else if (input.kind === 'literal') r = this.literal(input.ch);
    else if (input.kind === 'char' && input.ch === '`') {
      if (this.schemeId !== 'pinyin') this.scheme.leaveChinese(); // 沒打完的注音、倉頡碼刪除
      this.special.start();
      r = {};
    } else r = this.scheme.handle(input);
    if (r.commit) this.commit(r.commit);
    if (r.bell) this.bell(r.bell);
    return !!r.passthrough;
  }

  literal(ch) {
    return this.scheme.isComposing() ? this.scheme.insertLiteral(ch) : { commit: this.options().width(ch) };
  }

  commit(text) {
    if (!this.target || !text) return;
    if (editableOf(deepActive()) === this.target) insertText(this.target, text);
    else insertDetached(this.target, text);
  }

  /** 送出組字區全部內容 */
  flush() {
    this.special.cancel();
    if (this.scheme && this.scheme.isComposing()) this.commit(this.scheme.flush());
    this.render();
  }

  // ---- 焦點 ----------------------------------------------------------------
  focus(el) {
    const next = this.enabled ? editableOf(el) : null;
    if (next === this.target) return;
    if (this.target && this.composing && !this.moving) {
      // 焦點被移到別處（例如網頁自動切換）：先把文字補回原本的輸入框
      this.moving = true;
      this.flush();
      this.moving = false;
    }
    this.queue = [];
    this.target = next;
    this.prepare();
    this.render();
  }

  // ---- 事件 ----------------------------------------------------------------
  listen() {
    const on = (type, fn) => window.addEventListener(type, (e) => e.isTrusted && fn(e), true);
    on('keydown', (e) => this.onKeyDown(e));
    on('keypress', (e) => this.swallowed.has(e.code) && this.eat(e));
    on('keyup', (e) => {
      this.taps.keyup(e); // 送出訊息後輸入框可能已經停用或移除，仍要記錄放開
      if (!this.swallowed.delete(e.code)) return;
      this.released = { code: e.code, time: e.timeStamp };
      this.eat(e);
    });
    window.addEventListener('focusin', () => this.moving || this.focus(deepActive()), true);
    window.addEventListener('focusout', () => {
      if (this.moving) return;
      setTimeout(() => this.moving || !document.hasFocus() || this.focus(deepActive()), 0);
    }, true);
    on('blur', (e) => {
      if (e.target !== window) return;
      this.taps.reset();
      this.swallowed.clear();
      // 焦點進入 iframe 時，這個框架的輸入框已經沒有焦點
      this.focus(deepActive());
    });
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu']) {
      on(t, (e) => this.onMouse(e));
    }
    const move = () => this.target && this.overlay.place(this.target);
    window.addEventListener('resize', move, true);
    window.addEventListener('scroll', move, true);
    // 送出訊息後輸入框可能被網頁移除或搬動
    setInterval(() => {
      if (!this.target) return;
      if (!this.target.isConnected) this.focus(deepActive());
      else move();
    }, 700);
  }

  eat(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  onMouse(e) {
    const hit = this.overlay.hit(e);
    if (!hit) {
      this.taps.mouse();
      // 游標移動或按下「送出」之前，先把組字內容放進輸入框
      if (e.type === 'pointerdown' || e.type === 'mousedown') if (this.composing) this.flush();
      return;
    }
    // 不讓輸入框失去焦點，也不讓網頁以為點了對話框外面。
    // pointer 事件不能 preventDefault，否則瀏覽器不會產生後續的 mousedown
    e.stopImmediatePropagation();
    if (!e.type.startsWith('pointer')) e.preventDefault();
    if (e.type !== 'mousedown' || e.button !== 0) return;
    const win = this.scheme && (this.scheme.cand || this.scheme.assoc);
    switch (hit.action) {
      case 'toggle': this.toggle(); break;
      case 'cycle': this.cycle(); break;
      case 'width': this.toggleWidth(); break;
      case 'options': send({ type: 'openOptions' }); break;
      case 'prev': if (win) win.prevPage(); break;
      case 'next': if (win) win.nextPage(); break;
      case 'pick': {
        const r = win ? this.scheme.selectAt(Number(hit.value)) : {};
        if (r.commit) this.commit(r.commit);
        break;
      }
      default:
    }
    this.render();
  }

  onKeyDown(e) {
    const el = editableOf(e.composedPath()[0]) || editableOf(deepActive());
    if (this.enabled && el && el !== this.target) this.focus(el);
    if (!this.target || !el) return;
    this.taps.keydown(e);
    if (MODIFIERS.has(e.key)) return;
    if (e.isComposing || e.keyCode === 229) return; // 系統輸入法正在組字
    if (this.process(e)) {
      this.swallowed.set(e.code, e.timeStamp);
      this.eat(e);
      this.render();
    } else if ((e.key === 'Enter' || e.key === 'Escape') && this.isRepeat(e)) {
      this.swallowed.set(e.code, e.timeStamp);
      this.eat(e); // 按住 Enter 送出組字內容後，自動重複的 Enter 不能把訊息送出
    } else this.swallowed.delete(e.code);
  }

  /**
   * 是否為已攔截按鍵的自動重複。X11 的自動重複不一定有 repeat 標記（Xvfb 實測沒有），
   * 所以用「還沒放開就又按下」或「放開後立刻又按下」判斷；超過 1 秒視為漏收了 keyup。
   */
  isRepeat(e) {
    if (this.swallowed.has(e.code)) return e.repeat || e.timeStamp - this.swallowed.get(e.code) <= 1000;
    return this.released.code === e.code && e.timeStamp - this.released.time <= 15;
  }

  /** 回傳 true 表示按鍵已處理，不交給網頁 */
  process(e) {
    const { chinese, fullWidth } = this.state;
    const isChar = [...e.key].length === 1;

    if (e.key === ' ' && e.shiftKey && !e.altKey && !e.metaKey) {
      if (e.ctrlKey) return this.cycle(), true;
      if (chinese) return this.toggleWidth(), true;
    }

    const ready = this.scheme && this.schemeId === this.state.scheme;
    if (chinese && !ready) return this.enqueue(e, isChar);

    const composing = this.composing;
    if (e.key === 'Enter' && composing && (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey)) {
      this.feed({ kind: 'key', name: 'Enter' }); // 任何形式的 Enter 都只送出組字內容
      return true;
    }
    if (e.altKey || e.metaKey || e.ctrlKey || e.getModifierState('AltGraph')) {
      const sym = chinese && e.ctrlKey && !e.altKey && !e.metaKey ? ctrlSymbol(e.key) : null;
      if (sym) {
        this.special.cancel();
        this.feed({ kind: 'symbol', ch: sym });
        return true;
      }
      if (composing) this.flush(); // Ctrl+C、Ctrl+V 等：先送出組字內容再交給網頁
      return false;
    }

    if (isChar) {
      const numpad = e.location === KeyboardEvent.DOM_KEY_LOCATION_NUMPAD;
      if (chinese) {
        const input = { kind: numpad ? 'literal' : 'char', ch: e.key };
        if (this.special.active) input.kind = 'char';
        if (this.settings.chinesePunct) input.lastChar = charBefore(this.target);
        this.feed(input);
        return true;
      }
      if (composing) return this.feed({ kind: 'literal', ch: e.key }), true;
      if (fullWidth) return this.commit(fullWidthText(e.key)), true;
      return false;
    }

    if (!composing) return false;
    const name = KEYS[e.key];
    if (!name || (!chinese && /^(Up|Down|PageUp|PageDown)$/.test(name))) {
      if (/^(F\d+|Insert)$/.test(e.key) || name) this.flush();
      return false;
    }
    return !this.feed({ kind: 'key', name });
  }

  /** 詞庫載入中：先記下按鍵，載入後再依序處理 */
  enqueue(e, isChar) {
    this.prepare();
    if (e.ctrlKey || e.altKey || e.metaKey) return false;
    if (isChar) {
      const numpad = e.location === KeyboardEvent.DOM_KEY_LOCATION_NUMPAD;
      this.queue.push({ kind: numpad ? 'literal' : 'char', ch: e.key });
      this.bell('載入詞庫…');
      return true;
    }
    if (!this.queue.length || !KEYS[e.key]) return false;
    this.queue.push({ kind: 'key', name: KEYS[e.key] });
    return true;
  }

  // ---- 畫面 ----------------------------------------------------------------
  render() {
    if (!this.target) {
      this.overlay.hide();
      return;
    }
    let v = { preedit: '', caret: null, candidates: null };
    if (this.scheme) v = this.scheme.view();
    if (this.special.active) {
      const at = v.caret === null ? v.preedit.length : v.caret;
      const pre = this.special.view().preedit;
      v = { preedit: v.preedit.slice(0, at) + pre + v.preedit.slice(at), caret: at + pre.length, candidates: null };
    }
    const s = this.state;
    this.overlay.render(this.target, v, {
      chinese: s.chinese, label: LABELS[s.scheme], fullWidth: s.fullWidth,
      showBadge: this.settings.showBadge, fontSize: this.settings.fontSize,
    });
  }
}

const ime = new Ime();
ime.start().catch((err) => console.error('[中文輸入法]', err));
