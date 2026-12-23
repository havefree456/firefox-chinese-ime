# Build instructions (for add-on reviewers)

- OS: any (built on Windows 11; Ubuntu 24.04 works the same)
- Requires: Node.js 18 or later. No npm packages, no network access.

```bash
node tools/build.js
```

Output: `dist/firefox-chinese-ime-<version>.xpi`

`content.js` in the package is a plain concatenation of `src/engine/*.js` and
`src/content/*.js` (no minification). All other files are copied unchanged from
`src/` and `data/`.

The add-on is an offline Chinese input method. It handles keystrokes locally in
page text fields and makes no network requests. Learned candidate choices are
kept in `storage.local` only.
