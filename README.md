# 情侶空間 Couple Space

獨立的情侶小網站，跟理財記帳網站分開。React + TypeScript + Vite + Supabase。

## 功能

- **登入與配對**：兩人各註冊一個帳號，一人建立空間產生配對碼，另一人輸入後完成配對
- **一起倒數**：見面💕／紀念日🎂／旅行✈️，紀念日每年自動推到下一次並顯示第幾年，雲端即時同步
- **每日一問**：30 題題庫依日期出題，兩人同一天同題；自己送出前，資料庫 RLS 也會擋下對方回答；送出後不可修改
- **首頁儀表板**：兩人的心情、想你次數、下一個倒數、每日一問、一起清單進度與最新回憶集中呈現
- **心情狀態**：晴朗／開心／平靜／想你／累了／低落／有點氣／忙碌中，可加一句話，雲端即時同步
- **想你按鈕**：按一下就把想念送給對方，統計今天與累計次數，雲端即時同步
- **情侶貓**：首頁陪伴貓，可領每日點心、餵食與摸摸；按「想你」貓會跳出畫面蹭蹭（全畫面覆蓋層動畫，不擋點擊，播完自動退場），每日一問答完獎勵一條小魚乾可餵食；心情、親密度與等級存在本機 localStorage
- **一起清單**：約會／美食／旅行／日常／夢想分類、目標日期、篩選、整體與分類進度，雲端即時同步
- **照片牆／回憶時間軸**：上傳照片、標題、日期與一句話回憶，依月份分組；照片放在私人 Supabase Storage，只有兩位成員能用限時連結查看
- **手機版／PWA**：手機底部導覽、安全區、44px 以上觸控目標，可加到主畫面以 standalone 模式開啟；登入與共同資料不進離線快取
- **吵架冷靜室**：生氣時寫下來鎖 24 小時；內容只存在自己的裝置並依帳號分開，**不會上傳 Supabase**，也不會自動送出

## Supabase 同步設定

建議為情侶空間建立一個**新的、獨立的 Supabase 專案**，不要和理財網站共用資料庫。

### 1. 建立 Supabase 專案並執行 SQL

1. 到 [supabase.com](https://supabase.com) 建立新專案。
2. 左側選 **SQL Editor** → **New query**。
3. 打開本專案的 `supabase/migrations/20261218150000_couple_sync.sql`，全選複製，貼到 SQL Editor，按 **Run**。
4. 再打開 `supabase/migrations/20261218160000_couple_features.sql`，全選複製、貼上並按 **Run**。第二支會建立：
   - `mood_statuses`、`miss_you_events`、`memories`
   - 一起清單的 `category`／`target_date` 欄位
   - 私人 Storage bucket `couple-memories` 與照片 RLS
   - 新資料表的 Realtime publication

如果只部署新版前端、還沒執行第二支 migration，網站會顯示「新功能還差一步」，原本的倒數、每日一問與一起清單仍可使用；心情、想你與照片牆會在 migration 執行後啟用。

配對碼在資料庫只存 SHA-256 hash，有效期 7 天；配對完成後立即作廢。重新產生配對碼時，舊碼也會失效。

### 2. 設定 Auth 網址

在 Supabase Dashboard：

1. **Authentication → Providers → Email**：確認 Email provider 已啟用。
2. **Authentication → URL Configuration**：
   - **Site URL** 填正式網址，例如 `https://couple-space-three-omega.vercel.app`
   - **Redirect URLs** 至少加入：
     - `https://couple-space-three-omega.vercel.app/**`
     - `http://localhost:5173/**`（本機開發用）

如果開啟 email confirmation，註冊後要先點信箱裡的驗證連結才能登入；網站會顯示提示。只給兩個人用時，也可以依自己的偏好在 Auth 設定中關閉 confirmation。

### 3. 設定環境變數

到 Supabase **Project Settings → API** 複製：

- **Project URL**
- **anon / public key**

本機開發時，把 `.env.example` 複製成 `.env.local` 後填入：

```bash
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key
```

`.env.local` 已被 `.gitignore` 排除，不要把真正的 key commit 上 GitHub。前端只使用 anon key；資料權限由 RLS 控制，**不要**把 `service_role` key 放進前端或 Vercel 的 `VITE_` 環境變數。

### 4. 設定 Vercel 並重新部署

1. 到 Vercel 專案 → **Settings → Environment Variables**。
2. 新增 `VITE_SUPABASE_URL` 與 `VITE_SUPABASE_ANON_KEY`，套用到 Production（需要 Preview 時也一併勾選）。
3. 回到 **Deployments**，對最新部署按 **Redeploy**，或 push 一次新 commit 觸發部署。
4. 開啟正式網址，應該會看到登入／註冊畫面；若看到「還差 Supabase 設定」，代表環境變數還沒生效或部署還沒更新。

### 5. 兩人配對

1. 第一人註冊、登入，按 **建立空間並產生配對碼**。
2. 把畫面上的 10 碼配對碼傳給對方（例如 `AB3DE-FGHIJ`）。
3. 第二人用自己的信箱註冊、登入，在 **對方已經給我配對碼** 輸入配對碼並加入。
4. 兩邊畫面上方顯示「已和對方配對／即時同步中」就完成了。

之後任一人更新心情、按想你、新增或刪除倒數、勾選一起清單、送出每日回答或上傳回憶照片，另一邊會透過 Supabase Realtime 自動更新。每日一問仍維持「自己先回答，才能看到對方回答」。

### 6. 加到手機主畫面

- **iPhone Safari**：開啟正式網址 → 分享 → **加入主畫面**。
- **Android Chrome**：開啟正式網址 → 選單 → **安裝應用程式／加到主畫面**；網站偵測到安裝提示時，首頁上方也會出現「加到主畫面」卡片。

PWA 只快取網站外殼與靜態圖示；Supabase 登入、共同資料、Realtime 與私人照片不會寫入離線快取。

## 本機開發

需要 Node 20 以上（建議 Node 24）。先完成上面的 Supabase 設定與 `.env.local`。

```bash
npm install
npm run dev
npm test
npm run build
```

## 部署到 Vercel

1. 把這個資料夾推上 GitHub（新 repo，例如 `couple-space`）。
2. 到 [vercel.com](https://vercel.com) → Add New → Project，選這個 repo。
3. Framework Preset 會自動偵測 Vite；Build Command `npm run build`、Output Directory `dist`，不用改。
4. 依「Supabase 同步設定」加入兩個環境變數後再 Deploy。

之後每次 `git push`，Vercel 會自動重新部署。

## 隱私與權限邊界

- 未登入者不能讀寫共同資料。
- 每個帳號只能加入一個情侶空間，每個空間最多兩人。
- 心情、想你紀錄、倒數、一起清單與回憶只有空間成員能讀寫；一起清單文字、分類與目標日期建立後不能藉 API 竄改。
- 回憶照片放在私人 bucket，路徑綁定情侶空間與上傳者；只有成員能取得限時簽名連結，只有上傳者能刪除自己的照片。
- 想你紀錄不提供修改或刪除 policy；離開空間時自己的心情會刪除，回憶與想你紀錄保留給留下的人。
- 每日回答只能由本人新增，送出後不能修改或刪除；自己未回答前讀不到對方答案。
- 冷靜室沒有雲端資料表，只存在目前裝置的 localStorage，並依登入帳號分開保存。清除瀏覽器網站資料會一併刪掉冷靜室內容。
- 離開情侶空間時，自己的每日回答會刪除；共同倒數與願望保留給留下的人。若最後一人離開，整個空間刪除。

## 之後可以加

- 見面地圖打卡、推播通知、每日一問歷史回顧
