'use strict';
/* global browser, IME_DEFAULTS */
const $ = (id) => document.getElementById(id);
const schemeBoxes = [...document.querySelectorAll('#schemes input')];

async function load() {
  const r = await browser.storage.local.get('settings');
  const s = { ...IME_DEFAULTS.settings, ...r.settings };
  for (const id of ['doubleCtrl', 'chinesePunct', 'associated', 'showBadge', 'learning']) $(id).checked = s[id];
  for (const id of ['shiftToggle', 'pageSize', 'maxSyllables', 'fontSize']) $(id).value = s[id];
  for (const b of schemeBoxes) b.checked = s.schemes.includes(b.value);
  $('disabledSites').value = s.disabledSites.join('\n');
}

function save(e) {
  if (e.target.id === 'try') return;
  const d = IME_DEFAULTS.settings;
  const number = (id) => {
    const el = $(id);
    const n = Math.round(Number(el.value)) || d[id];
    el.value = Math.min(Number(el.max), Math.max(Number(el.min), n));
    return Number(el.value);
  };
  if (!schemeBoxes.some((b) => b.checked)) e.target.checked = true; // 至少保留一種輸入法
  const settings = {
    schemes: schemeBoxes.filter((b) => b.checked).map((b) => b.value),
    shiftToggle: $('shiftToggle').value,
    disabledSites: $('disabledSites').value.split('\n')
      .map((l) => l.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:].*$/, '')).filter(Boolean),
  };
  for (const id of ['doubleCtrl', 'chinesePunct', 'associated', 'showBadge', 'learning']) settings[id] = $(id).checked;
  for (const id of ['pageSize', 'maxSyllables', 'fontSize']) settings[id] = number(id);
  browser.storage.local.set({ settings });
}

document.addEventListener('change', save);
$('clear').addEventListener('click', async () => {
  await browser.runtime.sendMessage({ type: 'clearUser' });
  $('cleared').textContent = '已清除';
});
load();
