# 情侶空間 Couple Space

獨立的情侶小網站，跟理財記帳網站分開。React + TypeScript + Vite，原型資料存在瀏覽器 localStorage。

## 功能

- **一起倒數**：見面💕／紀念日🎂／旅行✈️，紀念日每年自動推到下一次並顯示第幾年
- **每日一問**：30 題題庫依日期出題，兩人同一天同題；先答完才能看對方的回答
- **願望清單**：想一起做的事，打勾完成、進度條
- **吵架冷靜室**：生氣時寫下來鎖 24 小時，解鎖後再決定要不要說出口，不會自動送出

## 本機開發

需要 Node 20 以上（建議 Node 24）。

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
4. 按 Deploy，完成後會拿到 `https://couple-space-xxx.vercel.app` 網址。

之後每次 `git push`，Vercel 會自動重新部署。

## 之後可以加

- 接 Supabase 兩人帳號同步（每日一問、願望清單即時共享）
- 心情天氣站、照片牆、見面地圖打卡
