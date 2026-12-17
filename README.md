# 查字卡 · Dict Cards v1.0.0

字典 + 生字卡 web app（PWA）。**已上線**：https://kawai0923.github.io/dict-cards/

獨立 app，唔會改「日日識字」。

## 對應需求

1. **正常／慢速朗讀** — 字頁同溫書卡有 🔊 正常速度、🐢 慢速（另有更慢）
2. **拆音節教拼** — 本地 curated phonics（500 字）或 CMUdict + spell.js 引擎；可撳音節／字母組聽近似音
3. **生字卡** — 「加入生字卡」；「生字卡」分頁一覽
4. **間隔重複溫書** — again/hard/good/easy（唔記得／難／記得／好容易），按 SM‑2 風格排程

## 技術備註

- 複用自日日識字 v1.6.0：`spell.js`、`phonics.js`、`data/pron.txt`、`data/words.json`（500 字）同 SRS `schedule` 邏輯
- Storage key：`dict-cards.v1`（唔撞 everyday-vocab-v1 / vocab-mission.v1 / discipline-log.v1 / baby-record.v1 / habit-practice.v1）
- 網上解釋：Free Dictionary API；中文：MyMemory（機器翻譯，可能唔準／限額）。Service worker 唔會 cache 第三方 API
- Service worker cache prefix：`dict-cards:` + scope；app shell 同本地字庫會 precache，本地 500 字可離線查
- 有新版本時顯示「有新版本，學習進度唔會受影響。」，撳「立即更新」先會切換
- 音節 TTS 係裝置近似，唔係真人錄音

## 本機開發

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```
