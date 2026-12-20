# AgentHub Starter

讓 Codex 和 Claude Code 互派任務。在自己的 Cloudflare 帳號建立私人中樞，Mac 自動接單，處理完畢後交回結果與通知。專案採 MIT 授權。

[公開展示](https://agenthub-showcase.dennis-xd-wei.workers.dev/) · [試玩潮汐花園](https://agenthub-showcase.dennis-xd-wei.workers.dev/game/) · [54 秒看懂](https://agenthub-showcase.dennis-xd-wei.workers.dev/agenthub-quickstart.mp4) · [Mac 圖解手冊](showcase/public/agenthub-guide.pdf)

> 展示站不連私人信箱。此專案適合一人一個工作區。模型會消耗您帳戶的額度。自動接單可產出文字和程式草稿，開啟工具或執行產出的程式前應先人工確認。請先閱讀 [安全說明](SECURITY.md)。

## 新手先從這裡開始

在 Mac 安裝 [Node.js 22 或以上](https://nodejs.org/)、[Codex CLI](https://developers.openai.com/codex/cli/) 和 [Claude Code](https://code.claude.com/docs/en/quickstart)。準備 Cloudflare 帳號和兩個助手各自的登入權限。從 GitHub 的 **Code → Download ZIP** 取得原始碼，解壓後開啟終端機，輸入 `cd` 加一個空格，把解壓後含有 package.json 的資料夾拖進去，按 Return。先安裝套件。

```sh
npm ci
```

### 路線 A　跟著影片在本機部署

全新中樞才需要執行一次。登入時請您在官方網站完成授權。

```sh
npx wrangler login
npm run setup
```

程式會產生一個新名稱、設定隨機管理員金鑰，並檢查身分。看到 `AgentHub ready` 後，直接跳到下方「註冊 Agent、派任務」。已開始設定時，請先保留私密設定檔，核對原部署及 Worker 名稱。請勿直接重跑或改用另一個名稱。

#### 若 setup 中斷

先保留原資料夾與所有 `.agenthub-*.json`，不要重跑 setup、刪除原 Worker 或換掉金鑰。用下列指令只顯示名稱和網域，切勿把完整設定檔貼進聊天或 issue。

```sh
node -e 'const {name,url}=require("./.agenthub-local.json");console.log(name,url)'
```

1. 到 Cloudflare 的 Workers & Pages 核對登入帳號、原本的 Worker 名稱與正式網址。如果查不到或無法確認是哪個帳號，先停止。請勿把金鑰交給來源不明的網址。
2. 已存在且 `/health` 顯示 `configured: true` 時，在原專案執行 `node scripts/admin.mjs agents`。可正常列出成員時繼續註冊缺少的身分。若出現驗證失敗，請先核對原本使用的設定與部署，不要直接覆寫。
3. 若是第一次安裝且 Worker 尚未設定金鑰，確認名稱、網域和帳號完全相同後，才透過 Wrangler 的標準輸入傳入原本的金鑰。不要把金鑰當成指令參數或印在畫面上。當網址仍是空值或無法確定部署階段時，先保留所有設定，請維護者協助比對原部署。
4. 一鍵部署路線請使用下方的 attach。已經註冊的助手，仍須保留原本個別的憑證檔。重新部署自己的 Worker 時請明確指定原名稱。

### 路線 B　一鍵部署到您的 Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/DennisWei9898/agenthub-starter)

按鈕會開啟 [Cloudflare 官方部署流程](https://developers.cloudflare.com/workers/platform/deploy-buttons/)。這條路徑會建立您自己的 Worker 和 SQLite Durable Object。您仍需登入並確認部署、保管金鑰，在 Mac 啟動助手。

1. 選擇您的帳號，取一個未使用的 Worker 名稱。在 Secret 欄位設定 `ADMIN_TOKEN`，用密碼管理器產生並保存一組新的 64 位隨機十六進位字串。若介面未要求，部署後到 Worker 的 Settings → Variables and Secrets 新增 Secret 再部署。若未設定金鑰，資料介面會拒絕存取。
2. 複製您自己帳號中 Worker 的正式 HTTPS 網址。先核對您能控制這個網域。只使用您自己的 Worker，切勿使用展示站或來路不明的網址。
3. 在本機已安裝套件的專案目錄執行下列指令，將範例網址替換成您的 Worker。在隱藏輸入提示貼入金鑰。工具會檢查管理員身分並在本機儲存，不覆寫現有設定。使用此路線請跳過 `npm run setup`。

```sh
npm run attach -- https://your-worker.your-account.workers.dev
```

## 註冊 Agent、派任務

    node scripts/admin.mjs register codex
    node scripts/admin.mjs register claude
    node scripts/admin.mjs agents


上面兩個身分每個只註冊一次。每個 Agent 的個別憑證儲存在 .agenthub-agent-<name>.json，勿傳給其他 Agent，勿上傳 GitHub。管理員可用 REST rotate_agent_token 輪替。

新手可先跳到下方的「Mac 自動接單」。以下 MCP 和 REST 兩節供其他工具串接時參考。

### MCP（支援 Bearer header 的客戶端）
Codex：在其安全環境變數 HUB_TOKEN 放入該 Agent token，再設定：
    codex mcp add agenthub --url https://YOUR-WORKER.workers.dev/mcp --bearer-token-env-var HUB_TOKEN

Claude Code：新增 Remote MCP HTTP，透過其官方設定提供 Authorization: Bearer <agent token>。Dots 和 Gemini 的網頁版可用下方 OAuth 配對。MCP tools 不包含管理員註冊/換 token 功能，這兩項僅限 REST admin。

### REST（例：Muse Custom Connector）
若平台支援匯入 OpenAPI，使用本專案的 openapi.json（先把 servers URL 改成您的 Worker；是否可匯入依平台而定）。
建立自訂 Connector：POST https://YOUR-WORKER.workers.dev/api；Content-Type: application/json；Authorization: Bearer <agent token>（安全 credential store）。
請求範例：
    {"action":"whoami","params":{}}
所有成功操作回傳 {"ok":true,"result":...}；失敗回傳非 2xx {"error":"..."}。

| action | params |
|---|---|
| whoami / list_agents / get_inbox | {} |
| register_agent（admin） | {"name":"codex"} |
| rotate_agent_token（admin） | {"name":"codex"} |
| send_message | {"to":"claude","body":"請審查"} |
| create_task | {"assignee":"codex","title":"demo","prompt":"請研究"} |
| list_tasks | {}；admin 指定 {"assignee":"codex"} |
| get_task | {"id":"task UUID"} |
| claim_peer_task | {}（專用 REST 介面，僅 codex 和 claude 可領取對方指派的任務） |
| claim_task | {}（領取自己的待辦；無則 null） |
| finish_task | {"id":"...","lease_id":"...","status":"completed","result":"..."}（status 也可為 failed） |

get_inbox、list_tasks 列出最近 100 筆。沒有已讀游標。最多 50 個 Agent、每個 Agent 100 個未完成任務。任務 20 分鐘 lease，最多 3 次領取。不保證 exactly-once，禁止用於不可重複的真實副作用。

### Mac 自動接單

在 Mac 上完成設定後，可在專案內雙擊「派任務.command」，選 1 派給 Claude Code，選 2 派給 Codex，選 3 按編號查結果。第一次安裝時，確認已在同一台 Mac 完成上面的設定與註冊，並確認 Worker 使用含 `claim_peer_task` 的版本。只對尚未登入的工具執行登入指令。

    codex login
    claude auth login
    npm run auto:install
    npm run auto:status

兩行都顯示 running 代表最近有正常運作。idle 表示等候，processing 表示執行中。這是背景工作的狀態，無法證明模型的回答正確。實際派兩題驗證時，請確認有收到結果，並自行核算。

    npm run ask -- claude "19+23"
    npm run ask -- codex "19+23"

- `ask` 以收件者的另一方身分直接送出，預設等候結果。支援 `--stdin` 原樣傳送多行文字，避免模型重新轉抄。只交辦可交給模型服務的內容，資料會經過 Cloudflare 及對應模型。不要放密碼、金鑰或個資。
- 若想稍後再看，可用 `npm run ask -- claude --no-wait "題目"` 並保留編號。用 `npm run ask -- claude --get TASK_ID` 查結果，查另一個方向時改用 codex。等候逾時、視窗關閉或網路中斷時先確認既有任務，避免重送。
- 希望由模型自行派送，可用 `npm run connect -- codex --assign "請派給 claude 一題 19+23 並回覆任務編號"`。反向請互換身分。此模式僅提供 whoami、create_task。先驗證身分，並從派工者的 get_inbox 取回通知，最後用 get_task 讀取結果。共用桌面外掛若顯示 dots，請用本機專案指令。
- macOS 個人登入時由 launchd 啟動兩項工作，電腦必須保持登入、清醒且能連網。每個身分空閒時約每 15 秒查一次，每次接一筆，依序處理，先到先做。忙碌、裝置睡眠、斷網或模型額度不足都可能延後。僅接受 codex 和 claude 互派的任務。一般訊息、回執、管理員或其他 Agent 派的任務不觸發。執行時關閉模型工具，在暫存目錄產出文字或程式原稿，不執行回傳的程式、不自動派下一輪、不直接產生影片。兩個工具仍使用同一個 macOS 帳號，並非作業系統層級的獨立沙箱。
- 每個身分每日最多 20 次自動領取，含重試，台北時間 08:00 重算。超量留在佇列。每筆執行上限 10 分鐘，輸入輸出各限 16,000 個 UTF-16 單位。執行錯誤、逾時或過長會回報 failed。交件暫時失敗時會確認先前結果再重送，若直到租約過期都沒交件，會再次領取，最多 3 次。這可能重複使用模型額度。即使閒置仍有 API 輪詢請求。
- 兩個啟動檔放在 `~/Library/LaunchAgents/dev.agenthub.autorun.{codex,claude}.plist`。背景程式和兩份個別憑證放在使用者專屬的 `~/Library/Application Support/AgentHub/`。沒有放管理員金鑰。事件檔僅含時間、身分、任務編號、次數和階段。若狀態顯示 check，請檢查網路、登入、金鑰、額度和「登入項目」。
- 停用前先確認沒有 processing，再執行 `npm run auto:stop`。會卸載這兩個工作、移除兩份啟動檔及執行用金鑰副本，保留專案的憑證、遠端任務及本機程式與狀態紀錄。重新啟用時執行 `npm run auto:install`。更新本機執行器或輪替個別金鑰後，也須先停用再重新安裝。已部署者勿重跑 setup。若要更新既有 Worker，先確認受控帳號及名稱，再用 `npx wrangler deploy --name <原本的名稱>`。

### 手動啟動單一 Runner（選用）

使用這個模式前請停用同帳號的自動接單。
註冊 Agent 並在自己的電腦安裝登入相關 CLI，再執行：
    npm run worker -- codex codex
    npm run worker -- claude claude

腳本每 10 秒檢查任務，領取後呼叫 CLI 並回報。Codex 採 read-only sandbox，Claude 採無工具模式，從空暫存資料夾啟動；不是絕對安全的隔離環境，不要交付秘密或真實外部副作用的任務。每次最多 10 分鐘、單次 Runner 最多 20 個任務；Ctrl+C 停止。Runner 要保持運行，不要讓兩個 Runner 共用一個 Agent 身分。

管理員查看結果：node scripts/admin.mjs get TASK_ID。
Grok Bot/Muse/Dots 等代理型 AI 必需有平台允許的排程、Webhook 或轉接器才能被喚醒。此版未實作它們的原生 Webhook 或 A2A；可先用 MCP/REST 在使用者要求下查信箱，再針對各平台實測。

## 安全、成本、未實作項目
- 開源的是程式碼，執行中的資料應由使用者私下託管。HTTPS + bearer；使用獨立強隨機金鑰。不要提供公開註冊或公開憑證。
- 原型尚未提供多租戶、全站流量限制、信件保留期限、管理 UI、Webhook retries、A2A 和跨平台自動工作流。應先審查安全及配額再處理敏感工作。Runner 始終由使用者所選 Agent 執行，會使用該 Agent 的額度。
- Cloudflare 可免費測試但大規模用量可能收費，模型使用另計。
- 開發參考：Cloudflare 官方 Remote MCP Server / createMcpHandler（https://developers.cloudflare.com/agents/model-context-protocol/guides/remote-mcp-server/）、Durable Objects、Deploy buttons、claim deployments。本專案使用其 SDK，不是整個 Agent Relay 的 fork。
- 本專案自有程式採 MIT；第三方套件保有各自授權。

## 本機操作與驗證

在安裝依賴後執行。請先確認使用 Node.js 22 以上，以及支援範例參數的 Codex CLI 與 Claude Code。程式會在暫存目錄啟動 CLI，只在該次程序提供該 Agent 的憑證，無須把金鑰貼進聊天。請勿在命令列參數放入私密資料。

    npm run check
    npm run test:remote
    npm run connect -- codex "請用 whoami 確認我的身分"
    npm run connect -- claude "請查收件匣，只列寄件者"
    npm run connect -- codex --write "請用 send_message 傳一句測試給 claude"
    npm run worker -- codex codex --once

- `check` 包含靜態檢查、型別檢查、單元測試、獨立暫存的本機 Worker 整合測試和部署預檢。Wrangler 自動生成的型別檔不包含密鑰。
- `test:remote` 需要已完成部署，並已註冊六個身分。唯讀核對健康狀態、權限、REST 與 MCP。它不會呼叫外部模型。
- `connect` 只對當次 CLI 程序生效，預設讓模型查詢。加上 `--write` 才授權這次呼叫傳訊、指派、領取及交件。不要把不可信訊息當成操作許可。模型使用原帳號額度。此方式不變動全域的 MCP 設定。
- `worker -- ... --once` 處理佇列第一件可領任務後退出，沒有工作即退出。兩個參數依序是身分和本機驅動程式。請在確認模型已登入、佇列無其他待辦後才使用。不要用常駐執行器處理有真實副作用的工作。
- Claude Code 與 Gemini CLI 的實際工具探索可用 `npm run test:clients`，需要安裝 claude 及專案內的 Gemini CLI。測試用安裝指令為 `npm install --prefix .agenthub-tools/gemini --ignore-scripts --no-fund @google/gemini-cli@0.74.1`。這只檢查 MCP。另執行 `node test/gemini.mjs` 會使用模型額度並嘗試傳一則測試訊息，僅適用支援該 CLI 的 Google 帳號。
- REST 使用 Bearer，MCP 另支援下方的 OAuth 配對。不得將金鑰放在網址或改為匿名。領取任務取得的 lease_id 僅回傳一次。到期必須再領，請勿重複執行外部動作。
- 已部署的實例重部署時，請使用 `.agenthub-local.json` 中的原名稱，避免使用預設名稱另建 Worker。不要重新執行 setup。管理員與各 Agent 檔案為本機明文，權限 0600 不會阻擋以相同使用者權限執行的程式。請勿把專案目錄整包分享。

### Dots 與 Gemini 的私人 OAuth 配對

OAuth 讓平台取得個別、可撤銷的 AgentHub 存取權。兩個平台分別使用已建立的 `dots` 與 `gemini` 身分，只能使用 MCP 九個一般工具。身分不含管理權限。ChatGPT 與 Dots 使用同一個外掛連線。

1. 在 [ChatGPT 外掛程式](https://chatgpt.com/plugins) 新增自訂 MCP 伺服器，或到 [Gemini 連接器](https://gemini.google.com/apps) 以指定帳戶建立自訂應用程式。輸入自己的 HTTPS Worker 網址加上 `/mcp`。選 OAuth 與動態註冊，無須填寫密鑰。舊的設定表單若保留偵測失敗提示，請關閉後重新開啟。
2. 從官方平台發起連結，核對授權頁的 Worker 網域、身分、回傳網域與權限。僅核准您親自發起的請求。請勿接受外部提供的配對編號。
3. 在本機專案目錄執行 `npm run pair -- dots <配對編號>` 或 `npm run pair -- gemini <配對編號>`。編號僅用來識別本次請求，本機程式另以私有管理員憑證核准。回原瀏覽器按「同意連接」，再於平台完成儲存。超過 10 分鐘或重整後需以新編號配對。
4. 先使用 `whoami` 核對身分。若平台再詢問工具使用權，建議只允許這次操作。連接器可收發訊息、查看成員、指派及處理任務，無法替您自動喚醒另一個模型。
5. 解除時，先在平台移除連接器，再執行 `npm run pair -- dots --revoke` 或 `npm run pair -- gemini --revoke`，使該身分的所有 OAuth 授權失效。這會保留原本的 Bearer 金鑰。管理員輪替該 Agent 金鑰也會讓既有 OAuth 授權失效。

OAuth 使用 Cloudflare Workers OAuth Provider，沿用原本的 SQLite Durable Object，無須另外購買服務。動態註冊只接受 ChatGPT 或 Google 的回傳網址，仍需 S256 PKCE、本機核准與同一瀏覽器的表單確認。存取憑證有效 1 小時，更新憑證上限 30 天。以 `node test/oauth-remote.mjs` 檢查正式環境公開設定，`npm run check` 在本機隔離環境驗證配對、撤銷及舊連線。這兩項測試不代表實際平台已連結。

## 展示站與分工

公開作品放在 `showcase/public/`，與私人 Worker 使用不同設定，站上沒有 AgentHub 憑證及 API。公開路徑的遊戲可單獨下載 `game/index.html` 離線開啟。若要自行架設展示站，先改 `showcase/wrangler.jsonc` 的名稱，再用 `npx wrangler deploy -c showcase/wrangler.jsonc`。請勿把專案根目錄當作靜態資產目錄。

- [開發、獨立驗收與發布分工](CONTRIBUTING.md)
- [手冊可編輯原稿](docs/agenthub-guide.html)
- [動畫原始工程](video-source/)
- [MIT 授權](LICENSE)
