'use strict';
/**
 * 辨認「單按／按兩下 Shift、按兩下 Ctrl」。
 *
 * 經遠端桌面（VNC／RDP）操作時，連線程式會在按鍵前後自動放開、按回 Shift，不能當成使用者按的 Shift：
 *   - Shift+Tab 會變成「放開 Shift、按下 Tab、按回 Shift」，全部發生在同一瞬間
 *   - 快速打字時，字與字之間會夾雜自動補上的 Shift
 * 所以放開 Shift 後先等 CONFIRM_MS 才切換，25 毫秒內緊接著其他按鍵或又按回 Shift 時不算；
 * 打完字 TYPING_GUARD_MS 內按下的 Shift 也不算。
 */
const TAP_MS = 1000; // 按住超過這個時間不算單按
const CONFIRM_MS = 80;
const FAKE_GAP_MS = 25;
const DOUBLE_MS = 400;
const TYPING_GUARD_MS = 200;
const HELD_MS = 1000;

class TapDetector {
  /**
   * @param {{onTap:(key:'Shift'|'Control')=>void, onDouble:(key:'Shift'|'Control')=>void, onIgnored?:()=>void,
   *   setTimer?:Function, clearTimer?:Function}} o  onTap：確認後的單按；onDouble：按兩下
   */
  constructor(o) {
    this.o = o;
    this.setTimer = o.setTimer || ((f, ms) => setTimeout(f, ms));
    this.clearTimer = o.clearTimer || ((t) => clearTimeout(t));
    this.lastTyped = -Infinity;
    this.reset();
  }

  reset() {
    if (this.pending) this.clearTimer(this.pending.timer);
    this.pending = null; // 已放開、等待確認的單按
    this.down = null; // {key, code, time, guarded}
    this.held = new Map(); // 按著的其他鍵 → 最後一次 keydown 的時間
    this.lastUp = { key: '', time: 0 };
    this.prev = null; // 上一次完成的單按 {key, time}
  }

  _settle(confirm) {
    const p = this.pending;
    if (!p) return;
    this.pending = null;
    this.clearTimer(p.timer);
    if (confirm) this.o.onTap(p.key);
  }

  /** 每個 keydown 都要呼叫；e 需要 key、code、timeStamp、repeat、ctrlKey、shiftKey、altKey、metaKey */
  keydown(e) {
    const t = e.timeStamp;
    if (e.key === 'Shift' || e.key === 'Control') {
      if (e.repeat || (this.down && this.down.code === e.code)) return; // 按住不放的自動重複
      // 放開後立刻又按下：自動重複或遠端桌面按回的 Shift，之後放開也不算單按
      const bounced = this.lastUp.key === e.key && t - this.lastUp.time <= FAKE_GAP_MS;
      this._settle(!bounced);
      const other = e.key === 'Shift' ? e.ctrlKey : e.shiftKey;
      // 網頁移除輸入框時可能漏收 keyup：超過 HELD_MS 沒有動靜的按鍵視為已放開
      for (const [code, at] of this.held) if (t - at > HELD_MS) this.held.delete(code);
      const clean = !bounced && !this.down && !this.held.size && !other && !e.altKey && !e.metaKey;
      this.down = { key: e.key, code: e.code, time: t, clean, guarded: t - this.lastTyped < TYPING_GUARD_MS };
      return;
    }
    if (this.down) this.down.clean = false;
    this.prev = null;
    if (this.pending) this._settle(t - this.pending.time > FAKE_GAP_MS);
    this.held.set(e.code, t);
    if (!e.ctrlKey && !e.altKey && !e.metaKey) this.lastTyped = t;
  }

  keyup(e) {
    const t = e.timeStamp;
    if (e.key !== 'Shift' && e.key !== 'Control') {
      this.held.delete(e.code);
      return;
    }
    const d = this.down;
    if (!d || d.code !== e.code) return;
    this.down = null;
    this.lastUp = { key: d.key, time: t };
    if (!d.clean || t - d.time > TAP_MS) {
      this.prev = null;
      return;
    }
    if (d.guarded) {
      this.prev = null;
      if (this.o.onIgnored) this.o.onIgnored(d.key);
      return;
    }
    if (this.prev && this.prev.key === d.key && t - this.prev.time <= DOUBLE_MS) {
      this.prev = null;
      this.o.onDouble(d.key);
      return;
    }
    this.prev = { key: d.key, time: t };
    this.pending = { key: d.key, time: t, timer: this.setTimer(() => this._settle(true), CONFIRM_MS) };
  }

  /** 滑鼠操作（例如 Shift+點選）：按著的 Shift 不算單按 */
  mouse() {
    if (this.down) this.down.clean = false;
    this.prev = null;
  }
}

module.exports = { TapDetector };
