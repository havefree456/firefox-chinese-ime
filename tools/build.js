#!/usr/bin/env node
'use strict';
/**
 * 打包成 dist/firefox-chinese-ime-<版本>.xpi（不需要任何 npm 套件）
 *   node tools/build.js
 * 內容腳本不能使用 require，所以把 src/engine 與 src/content 合併成一個 content.js。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const read = (p) => fs.readFileSync(p);

function bundle(entry) {
  const mods = new Map();
  const visit = (file) => {
    const id = path.relative(SRC, file).replace(/\\/g, '/');
    if (mods.has(id)) return id;
    mods.set(id, '');
    const code = read(file).toString('utf8').replace(/require\('(\.[^']+)'\)/g, (_, rel) => {
      return `require('${visit(path.join(path.dirname(file), rel + '.js'))}')`;
    });
    mods.set(id, code);
    return id;
  };
  const main = visit(path.join(SRC, entry));
  const defs = [...mods].map(([id, code]) => `'${id}': function (module, exports, require) {\n${code}\n}`);
  return `/* 由 tools/build.js 產生，請修改 src/ 內的檔案 */
(() => {
const defs = {\n${defs.join(',\n')}\n};
const cache = {};
const load = (id) => {
  if (!cache[id]) {
    const m = (cache[id] = { exports: {} });
    defs[id](m, m.exports, load);
  }
  return cache[id].exports;
};
load('${main}');
})();
`;
}

const TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** 最小的 zip 寫入器；時間固定，相同內容會產生相同的檔案 */
function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name, 'utf8');
    const packed = zlib.deflateRawSync(data, { level: 9 });
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0);
    h.writeUInt16LE(0x800, 2);
    h.writeUInt16LE(8, 4);
    h.writeUInt16LE(0, 6);
    h.writeUInt16LE(0x5c21, 8);
    h.writeUInt32LE(crc32(data), 10);
    h.writeUInt32LE(packed.length, 14);
    h.writeUInt32LE(data.length, 18);
    h.writeUInt16LE(n.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, n, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail, n]));
    locals.push(local);
    offset += local.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const version = JSON.parse(read(path.join(SRC, 'manifest.json'))).version;
const files = [['manifest.json', read(path.join(SRC, 'manifest.json'))]];
for (const f of ['shared.js', 'background.js', 'options.html', 'options.css', 'options.js', 'icons/icon.svg']) {
  files.push([f, read(path.join(SRC, f))]);
}
files.push(['content.js', Buffer.from(bundle('content/main.js'))]);
for (const f of fs.readdirSync(path.join(ROOT, 'data')).sort()) files.push(['data/' + f, read(path.join(ROOT, 'data', f))]);
for (const f of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) files.push([f, read(path.join(ROOT, f))]);

fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const out = path.join(ROOT, 'dist', `firefox-chinese-ime-${version}.xpi`);
fs.writeFileSync(out, zip(files));
console.log(`${out}（${(fs.statSync(out).size / 1024 / 1024).toFixed(2)} MB）`);
