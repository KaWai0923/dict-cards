# 查字卡 · Dict Cards v1.1.0

字典 + 生字卡 web app（PWA）。**已上線**：https://kawai0923.github.io/dict-cards/

## 功能
- 查英文字：精選 500 字 + 本地離線詞庫（約 17,489 個，繁體解釋）+ 網上補充
- 發音：優先本地真人錄音（Wikimedia Commons / Lingua Libre），精選字若無真人則用 Piper 合成；正常／慢速／更慢用 playbackRate
- 音節拆解、生字卡、間隔重複溫書
- Storage key：`dict-cards.v1`（唔撞 everyday-vocab-v1 / vocab-mission.v1 / discipline-log.v1 / baby-record.v1 / habit-practice.v1）

## 離線發音策略
- Service worker 只 precache app shell、字庫同 `audio/index.json`（唔預載上萬個 mp3，避免安裝失敗）
- 第一次播放某個字嘅 mp3 後會寫入 runtime audio cache；之後冇網都可以再播
- 從未播過嘅字，離線時未必有聲（會退回系統語音／逐音節）

## 授權
見 `credits.html`（首頁「發音來源同授權」）、`data/ATTRIBUTION.txt` 同 `audio/index.json` 嘅 source 欄。

## 更新
有新版本時顯示「有新版本，學習進度唔會受影響。」，撳「立即更新」先會切換。
