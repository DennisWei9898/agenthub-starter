# AgentHub · 54 秒上手

這是 Mac 版六幕安裝動畫的製作原始碼。畫面示範 Codex 與 Claude Code 怎麼互派一道加法題，收到回答後核對兩個方向。實際安裝時請依 AgentHub 專案的 README 逐步操作。

| 時間 | 主題 | 要看哪裡 |
|---|---|---|
| 00–06 秒 | 兩個 AI 互派任務 | 信封送出 19 + 23，帶回答案 42。 |
| 06–15 秒 | 下載專案，安裝套件 | 準備好三個工具，解壓原始碼後在專案執行 npm ci。 |
| 15–24 秒 | 首次設定私人中樞 | 完成 Cloudflare 登入。只有全新中樞需要執行 setup。 |
| 24–36 秒 | 兩邊註冊，各自登入 | 兩個身分各有一份金鑰，請保存在自己的電腦。 |
| 36–45 秒 | 啟用自動接單 | 確認兩邊的背景程式都在運作。Mac 須登入、連網並保持清醒。 |
| 45–54 秒 | 互測算出四十二 | 狀態顯示 completed 後，還要核對回傳答案。 |

## 如何重製短片

需要 Node.js 與 npm、Python 3 與 NumPy、FFmpeg、ffprobe，以及供 Mografy 試繪的 Chromium。驗證另需 Tesseract 和英文辨識資料。請在這份原始碼的目錄、同一個 Python 環境內執行。

~~~sh
python3 build.py review
python3 build.py export
python3 verify.py
~~~

第一次執行會依鎖定檔安裝 Mografy 0.1.8 到上一層的隱藏資料夾 `.work`。檢查其 `film/renders` 內的預覽圖，再輸出。成片、封面和字幕寫到上一層，重製會覆寫同名檔案。動畫程式只排版示範指令，沒有執行影片中的部署或派工指令。

- `shots.json` 放六幕標題、十八句字幕與終端機指令。`scenes/main.ts` 繪製角色、信封、動作和文字。字型由 Mografy 套件提供的 [Noto CJK 子集](assets/OFL-NotoCJK.txt) 搭配系統字型顯示。
- `score.py` 以數學波形合成原創的十八小節雙聲道配樂，沒有使用外部音檔或人聲。成片為每秒 24 幀、1080 × 1920、H.264 與 AAC。
- `verify.py` 完整解碼影片，量測每秒音量、全片響度與真峰值。另逐幀檢查黑畫面、空白畫面和進度信封，並在 5 次轉場各檢查 23 幀位置。從成片擷取 5 個終端機區域，用文字辨識逐行比對 11 條指令。用同一時間點再抽取封面並比對檔案。
- [本版驗證紀錄](verification.json) 記載此次輸出的數據與檔案摘要。重製時的新紀錄、截幀和指令圖會寫入 `.work`。作業系統字型與編碼器版本不同時，重製出的檔案摘要和辨識結果可能不同。若核對失敗，請打開該次截幀閱讀實際畫面。

## 製作與致謝

製作流程參考 [AI Video Production Skill](https://github.com/DennisWei9898/ai-video-production-skill)，動畫使用 [Mografy](https://github.com/mografy/mografy)。感謝 [13soul Storyboard Studio](https://github.com/chenisan/13soul-storyboard-studio) 的分鏡觀念。Muse 協助文字審稿，兩個助手保持固定左右位置，信封連續移動，指令與字幕由程式排版。角色、道具與配樂均為本片原創。所有操作畫面為教學示意。
