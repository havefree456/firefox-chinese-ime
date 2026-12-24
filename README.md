# Firefox 中文輸入法（注音／拼音／倉頡）

不需要在作業系統安裝中文輸入法，直接在 Firefox 網頁的輸入框輸入繁體中文。
適合 RHEL 8.8 這類沒有中文輸入法、無法連網、也沒有管理員權限的環境，
主要用途是在網頁版 AI 工具（ChipAgents、Claude Code 等）中打中文。

- **注音**（大千鍵盤，整句選字）、**拼音**（整句轉換、簡拼）、**倉頡**，**操作方式與外觀比照微軟注音**
- 詞庫全部內建，**完全離線**，套件不會連線到任何網路位址
- **組字中的 `Enter` 只會把字放進輸入框，不會把訊息送出去**；再按一次 `Enter` 才送出
- 組字內容直接顯示在輸入框的游標處（虛線底線），直式候選字視窗貼在字的下方；
  只是畫在網頁上的圖層，按 `Enter` 之前不會更動網頁編輯器的內容

## 安裝（不需要管理員權限、不需要網路）

需要 **Firefox 128 以上**，一般版和 ESR 都可以。安裝檔已經由 Mozilla 簽署，不需要修改 `about:config`。

先把 `firefox-chinese-ime-1.1.0-signed.xpi`（在 [Releases](https://github.com/havefree456/firefox-chinese-ime/releases) 或 `dist/`）複製到 RHEL 機器上，例如家目錄。

### 方法一：從附加元件頁面安裝（建議）

1. 網址列輸入 `about:addons`，左側選「擴充套件」（Extensions）。
2. 按右上方的齒輪 →「從檔案安裝附加元件…」（Install Add-on From File…）。
3. 選擇 `firefox-chinese-ime-1.1.0-signed.xpi`，再按「新增」（Add）。

### 方法二：用指令開啟安裝檔

```bash
firefox ~/firefox-chinese-ime-1.1.0-signed.xpi
```

右上角出現安裝提示後按「新增」（Add）。如果只看到空白網頁、沒有出現提示，請改用方法一。

### 方法三：只用指令安裝（不用按「新增」）

1. **先關閉所有 Firefox**。這個帳號至少要開過一次 Firefox，才會有設定檔資料夾。
2. 公司的終端機預設可能是 `tcsh`，先執行 `bash`，再貼上：

   ```bash
   XPI=~/firefox-chinese-ime-1.1.0-signed.xpi
   P=$(ls -td ~/.mozilla/firefox/*/prefs.js ~/.config/mozilla/firefox/*/prefs.js 2>/dev/null | head -1)
   P=${P%/prefs.js}; echo "設定檔資料夾：$P"
   if [ -n "$P" ] && [ -f "$XPI" ]; then
     mkdir -p "$P/extensions"
     cp "$XPI" "$P/extensions/firefox-chinese-ime@offline.local.xpi"
     echo 'user_pref("extensions.autoDisableScopes", 14);' >> "$P/user.js"
     echo "完成，請啟動 Firefox"
   else
     echo "找不到設定檔資料夾或安裝檔"
   fi
   ```

3. 啟動 Firefox：`firefox &`

指令會安裝到最近用過的設定檔；找錯資料夾時，把 `P` 改成 `about:support` 顯示的「設定檔目錄」（Profile Directory）。
`autoDisableScopes` 設成 `14`，是讓放進設定檔資料夾的套件自動啟用（預設會先停用，等使用者確認）。

### 安裝後

- **重新整理已經開著的網頁**。點一下輸入框，右下角會出現模式標籤 `英｜注音｜半｜⚙`，單按 `Shift` 就可以開始打中文。
- **Firefox 150 以上才需要**：在 `about:config` 把 `widget.gtk.native-emoji-dialog` 改成 `false`，
  否則 `Ctrl+.`、`Ctrl+;` 會開啟表情符號視窗。

升級時直接安裝新版即可，設定與選字學習會保留；升級後請重新整理網頁。

### 裝不起來時

| 狀況 | 處理方式 |
| --- | --- |
| 用指令開啟安裝檔，只出現空白網頁 | 改用方法一，從 `about:addons` 安裝 |
| 顯示「未經驗證，無法安裝」 | 確認用的是檔名有 `-signed` 的檔案、Firefox 是 128 以上，並確認電腦的日期時間正確 |
| 顯示與這個版本的 Firefox 不相容 | Firefox 低於 128。舊版的憑證已經過期，無法使用簽署過的套件 |
| 安裝被系統管理員封鎖 | 公司用政策限制了套件。在 `about:policies` 可以看到有哪些限制，需要請管理員放行 |

套件需要「存取您所有網站的資料」權限，因為它必須在網頁中接收按鍵、把字放進輸入框。

## 切換

| 按鍵 | 功能 |
| --- | --- |
| 單按 `Shift` | 切換中／英 |
| `Ctrl+Shift+Space` 或快速按兩下 `Ctrl` | 切換輸入法：注音 → 拼音 → 倉頡 |
| `Shift+Space`（中文模式） | 切換全形／半形 |
| 點右下角標籤 | 切換中／英、輸入法、全形／半形，`⚙` 開啟設定 |
| 工具列圖示 | 切換中／英 |

模式由所有分頁共用。切換鍵只在輸入框有焦點時有作用。

**經 VNC 等遠端桌面操作**：連線程式會自動放開、按回 `Shift`，套件會辨認並忽略。
為了避免誤判，打完字 0.2 秒內按的 `Shift` 不會切換。
如果仍會誤切換，可以在設定中改成「按兩下 Shift」或「不使用 Shift」。
如果沒按 `Shift`，打注音卻變成大寫英文，可能是兩邊電腦的 `Caps Lock` 狀態不同：
在 VNC 視窗中按一下 `Caps Lock`，或在設定關閉「按住 Shift 打英文」。

## 組字

| 按鍵 | 功能 |
| --- | --- |
| `Enter`（含 `Shift+Enter`、`Ctrl+Enter`） | 把組字內容放進輸入框，不會送出訊息或換行 |
| `Esc` | 清除組字內容 |
| 空白鍵 | 注音：一聲，或開啟候選字；拼音、倉頡：選反白的字 |
| `↓` / `↑` | 注音：開啟候選字／直接換下一個候選字；候選字開啟時移動反白 |
| `1`–`9` 或滑鼠點選 | 選字 |
| `Tab` / `→` | 候選字開啟時往右展開成表格，每一欄是一頁；展開後 `←` `→` 換欄 |
| `PageDown` / `PageUp` | 候選字換頁（注音的空白鍵也是下一頁） |
| `Shift`+字母 | 輸入英文，不用切換中／英 |
| `←` `→` `Home` `End` | 注音：候選字沒開啟時，移動游標修改中間的字 |

- 中文、符號、數字依序留在組字區，按 `Enter` 才放進輸入框。切換成英文後可以接著打英文，例如「你好abc」。
- **按住 `Shift` 打字母會輸入英文**：平常是大寫，`Caps Lock` 開著時是小寫，例如 `su3` `Shift+O` `Shift+K` `cl3` → 你OK好。
  沒按 `Shift` 時照常打注音，`Caps Lock` 開著也一樣。接著要打空白時請先放開 `Shift`（`Shift+Space` 是切換全形／半形）。
- 組字中用滑鼠點別處（例如「送出」按鈕）或按 `Ctrl` 組合鍵，會先把組字內容放進輸入框。
- 注音模式的上排數字鍵是注音符號，要打數字請用數字鍵盤，或先切換成英文。

範例：`su3cl3` → 你好、`5j/ jp6` → 中文；拼音 `woxiangyaoyigezhongwenshurufa` → 我想要一個中文輸入法。

## 標點符號（中文模式）

| 按鍵 | 輸出 | 按鍵 | 輸出 |
| --- | --- | --- | --- |
| `Ctrl+,` | ， | `Ctrl+Shift+/` | ？ |
| `Ctrl+.` | 。 | `Ctrl+Shift+1` | ！ |
| `Ctrl+;` | ； | `Ctrl+Shift+;` | ： |
| `Ctrl+'` | 、 | `Ctrl+Shift+9` `0` | 「 」 |
| `Ctrl+[` `]` | 【 】 | `Ctrl+Shift+,` `.` | 《 》 |
| `Ctrl+Shift+[` `]` | ｛ ｝ | `Ctrl+Shift+2`～`8`、`'` | ＠＃＄％＾＆＊＂ |

- 不按 `Ctrl` 的符號是半形。設定中可以改成不按 `Ctrl` 也輸出中文標點，例如 `Shift+,` → ，。
- `` ` `` + 符號 → 全形符號，例如 `` `( `` → （；`` `U4e00 `` + 空白 → 一（Unicode 碼）；`` `BA440 `` → 一（Big5 碼）。
- 中文模式下這些組合鍵不會傳給網頁。在網頁終端機中需要 `Ctrl+[` 時，請先切換成英文。

## 與微軟注音的差異

外觀與候選字按鍵依[微軟官方說明](https://support.microsoft.com/topic/ef596ca5-aff7-4272-b34b-0ac7c2631a38)，其餘操作參考 vscode-chinese-ime 1.6。
沒有做到或刻意不同的部分：

- 組字內容按 `Enter` 才真正放進網頁，所以組字中輸入框不會自動長高，「送出」按鈕也可能還是停用狀態。
- 候選字與整句轉換來自小麥注音的詞庫，排序和微軟注音不同；選過的字詞會記住。
- 沒有 `Ctrl+Alt+,` 符號小鍵盤、輸入法面板（手寫），也沒有「自動將中文模式中的按鍵順序變更為英數字元」。
- `Shift+Space` 只在中文模式切換全形／半形，避免打英文大寫時誤觸。
- 只支援標準（大千）鍵盤排列。`Ctrl+Shift+Space`、按兩下 `Ctrl` 是切換注音／拼音／倉頡，為本套件自己的按鍵。
- 展開後的表格以「每一欄一頁」排列，微軟官方說明沒有寫明排列方式。

## 限制

- 只能用在**網頁內容**。Firefox 的網址列、搜尋列、`about:` 頁面不能使用，這是瀏覽器對擴充套件的限制；
  要搜尋中文時，可以先在網頁或設定頁的「試打」欄位打好再複製。
- 用 `file://` 開啟的本機網頁可能無法使用（Firefox 153 測試結果）；一般的 `http`、`https` 網頁不受影響。
- 密碼欄位不處理。
- 組字內容在某個網站的位置或樣式不正常時，可以在設定關閉「組字內容直接顯示在輸入框的游標處」，改用浮動的組字框。
  網頁終端機、游標被捲到看不見的地方時，會自動改用組字框。
- 隱私瀏覽視窗需要另外允許：`about:addons` → 中文輸入法 → 「在隱私瀏覽視窗執行」。
- 某個網站的快速鍵與輸入法衝突時，可以在設定的「停用的網站」加入該網域。

## 開發

```bash
node --test test/engine.test.js   # 單元測試
node tools/build.js               # 產生 dist/*.xpi（不需要 npm 套件）
```

自己打包的 `.xpi` 沒有簽章。要永久安裝，需要到 [addons.mozilla.org](https://addons.mozilla.org/developers/) 選「由您自己託管」（On your own）送簽，
每次送簽都要提高 `src/manifest.json` 的版本號，並附上原始碼（建置說明見 [BUILD.md](BUILD.md)）。
開發時可以在 `about:debugging#/runtime/this-firefox` 暫時載入，關閉 Firefox 後就會消失。

| 路徑 | 內容 |
| --- | --- |
| `src/engine/` | 輸入法引擎，移植自 vscode-chinese-ime，規則比照 zhterm 1.4.0 |
| `src/content/main.js` | 按鍵攔截與組字流程 |
| `src/content/taps.js` | 辨認單按 `Shift`，排除遠端桌面的假 `Shift` |
| `src/content/editable.js` | 找出輸入框、把文字放進網頁 |
| `src/content/inline.js` | 把組字內容畫在輸入框的游標處 |
| `src/content/overlay.js` | 候選字視窗、浮動組字框、模式標籤 |
| `src/content/keys.js` | 分辨 `Shift`+字母、數字鍵盤 |
| `src/background.js` | 提供詞庫、保管學習記錄 |

詞庫授權見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
