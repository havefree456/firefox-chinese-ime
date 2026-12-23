'use strict';
/* global browser, IME_DEFAULTS */
/**
 * 背景頁：提供詞庫檔案、保管選字學習記錄、更新工具列圖示。
 * 只讀取套件內的檔案，不會連線到任何網路位址。
 */
const FILES = {
  zhuyin: ['bopomofo.txt'],
  pinyin: ['bopomofo.txt', 'pinyin.json'],
  cangjie: ['cangjie.txt'],
};
const LABELS = { zhuyin: '注音', pinyin: '拼音', cangjie: '倉頡' };

async function readData(name) {
  const res = await fetch(browser.runtime.getURL('data/' + name));
  if (!res.ok) throw new Error('讀取詞庫失敗：' + name);
  return res.text();
}

// ---- 選字學習：由背景頁統一寫入，多個分頁同時使用時才不會互相覆蓋 ----
let user = null;
const userReady = browser.storage.local.get('user').then((r) => {
  user = r.user && typeof r.user === 'object' ? r.user : {};
});
let saveTimer = null;

async function learn(key, text) {
  await userReady;
  user[key] = [text, ...(user[key] || []).filter((t) => t !== text)].slice(0, 5);
  if (!saveTimer) {
    saveTimer = setTimeout(() => {
      saveTimer = null;
      browser.storage.local.set({ user });
    }, 500);
  }
}

async function broadcast(message, exceptTab) {
  for (const tab of await browser.tabs.query({})) {
    if (tab.id !== exceptTab) browser.tabs.sendMessage(tab.id, message).catch(() => {});
  }
}

browser.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== browser.runtime.id || !msg) return undefined;
  switch (msg.type) {
    case 'load': {
      const names = (FILES[msg.scheme] || []).concat('big5.txt').filter((n) => !msg.have.includes(n));
      return Promise.all([Promise.all(names.map(readData)), userReady]).then(([texts]) => ({
        files: Object.fromEntries(names.map((n, i) => [n, texts[i]])),
        user,
      }));
    }
    case 'learn':
      learn(msg.key, msg.text);
      broadcast(msg, sender.tab && sender.tab.id);
      return undefined;
    case 'clearUser':
      return userReady.then(async () => {
        user = {};
        await browser.storage.local.set({ user });
        broadcast(msg);
      });
    case 'openOptions':
      browser.runtime.openOptionsPage();
      return undefined;
    default:
      return undefined;
  }
});

// ---- 工具列圖示：顯示目前模式，按一下切換中／英 ----
async function getState() {
  const r = await browser.storage.local.get('state');
  return { ...IME_DEFAULTS.state, ...r.state };
}

async function showState() {
  const s = await getState();
  browser.browserAction.setBadgeText({ text: s.chinese ? LABELS[s.scheme][0] : '英' });
  browser.browserAction.setBadgeBackgroundColor({ color: s.chinese ? '#c2410c' : '#6b7280' });
  browser.browserAction.setTitle({ title: `中文輸入法：${s.chinese ? '中·' + LABELS[s.scheme] : '英'}（按一下切換）` });
}

browser.browserAction.onClicked.addListener(async () => {
  const s = await getState();
  await browser.storage.local.set({ state: { ...s, chinese: !s.chinese } });
});
browser.storage.onChanged.addListener((c) => c.state && showState());
showState();
