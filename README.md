# 🐡 河豚派對 Krillion Puffer Party

A party word game for 2–8 players. The host's laptop or TV is the big screen. Everyone joins by scanning a QR code and types answers on their phone. Claude fact-checks every answer.

## 玩法 How to play

1. 主持人打開網站，大螢幕會顯示 QR Code 和房號。
2. 每個人用手機掃 QR Code，輸入名字加入（2–8 人）。
3. 遊戲開始後，系統隨機挑一個人先答，之後依序輪流。
4. 每一題都有一個主題，例如「YouTube 點擊量 50 萬以上的音樂」。輪到你時，要在 **10 秒** 內送出一個符合主題的答案（大廳可調）。
5. 以下情況都會吃一個 ✕：超時、答錯、跟已經答過的重複，或按「不知道」。
6. **3 個 ✕ 就出局**。每吃一個 ✕，你的河豚就會再脹大一點。
7. 這一題答錯過（含答錯、重複、超時、不知道）的人，下次又輪到他時就直接換新題目，由他先答。
8. 最後剩下的那隻河豚獲勝 🏆

小技巧：還沒輪到你的時候，手機上已經可以先把答案打好。

## How it works

```
Phone ──WebRTC (PeerJS)──▶ Host browser (runs the game) ──▶ /api/judge (Vercel) ──▶ Claude
```

- **No game server.** The host's browser runs the game. Phones connect to it directly over WebRTC, using PeerJS's free public broker to find each other. Vercel only serves static files plus two small API routes.
- **Almost-instant verdicts:** while players type (even before their turn), their phone sends drafts to the host. The host pre-checks the drafts of the player on the clock and the next two in line, so when they hit send the verdict is usually already cached and appears instantly. A brand-new answer typed at the last second takes about one round trip, around a second with Haiku.
- **The game never stalls on the AI:**
  1. The server retries when the API is rate-limited, overloaded or erroring, and switches to a fallback model (`claude-sonnet-5-5`) if Haiku keeps failing. Rate limits are per model, so the fallback has its own budget.
  2. The host keeps pre-checks inside your API's per-minute limit, which it reads from the API's response headers, and spaces them out. Real answers always have room.
  3. If an answer still has no verdict after 4.5 seconds, it **counts as a pass**, tagged 「AI 沒回應」 on screen. The host can overrule with **O**. In the lobby you can switch this to "let the host decide" instead.
  4. The lobby runs a real test check on load. It shows the response time, or the exact problem (bad key, no credit, rate limit) before the game starts.
- **AI referee:** `/api/judge` asks Claude whether an answer fits the category. Answers Claude can't verify come back as "unsure": they **count as wrong** and get an 「AI 不太確定」 tag on screen. The host can overrule with **O**.
- **The host can always override:** press **O** during a verdict to overrule it, or **Y**/**N** to judge by hand.
- **Optional AI categories:** `/api/category` generates new categories when the source is set to 「AI 出題」.

## Deploy (GitHub + Vercel)

1. Push this folder to a new GitHub repo.
2. In Vercel, choose **Add New → Project**, then import the repo. Leave the defaults: no build command and no framework.
3. Under **Settings → Environment Variables**, add:
   - `ANTHROPIC_API_KEY` = your key from <https://console.anthropic.com> (**required for the AI referee**)
   - `ANTHROPIC_FALLBACK_MODEL` (optional): defaults to `claude-sonnet-5-5`. Set it to `none` to disable the fallback.
   - `ANTHROPIC_MODEL` (optional): defaults to `claude-haiku-5-5`, the fastest and cheapest. Set it to `claude-sonnet-5-5` for a slower but more knowledgeable referee.
4. Redeploy so the new variables take effect. Open `https://your-app.vercel.app` on the big screen.

### Wi-Fi 連不上？設定中繼伺服器（建議，免費）

很多 Wi-Fi 會擋住「手機直接連到主持人電腦」，像是訪客網路、Mesh 路由器、電信業者送的分享器（AP isolation／沒有 hairpin NAT）。設定 TURN 中繼伺服器後，直連失敗時會自動改走中繼。Cloudflare 每月免費 1,000 GB，這個遊戲一晚只用幾 KB。

1. 到 <https://dash.cloudflare.com> 註冊（免費，不用信用卡）。
2. 左側選單找 **Realtime**（舊名 Calls）→ **TURN Server** → **Create**，取個名字。
3. 會拿到兩個值：**Turn Token ID** 和 **API Token**。API Token 只會顯示一次，記得先複製起來。
4. Vercel → Settings → Environment Variables 新增：
   - `CLOUDFLARE_TURN_KEY_ID` = Turn Token ID
   - `CLOUDFLARE_TURN_API_TOKEN` = API Token
5. Redeploy。大廳 QR Code 下方出現「🛰 中繼伺服器已啟用」就完成了。

大廳每個玩家下面會顯示 ⚡ 直連 或 🛰 中繼，方便你看出是哪支手機的網路有問題。手機第一次直連失敗時，會自動改成只走中繼重試，之後斷線重連也會直接走中繼。

用別家 TURN 也可以：改設 `TURN_URLS`（逗號分隔）、`TURN_USERNAME`、`TURN_CREDENTIAL`。

Without an API key, the game still works: it switches to host judging and the built-in category bank.

## Host controls

| Key | Action |
|---|---|
| `Y` / `N` | Pass / fail the current answer by hand |
| `O` | Overrule the verdict on screen |
| `Space` | Pause / resume |
| `S` | Skip to a new category |
| `F` | Fullscreen |
| `M` | Mute |

Settings in the lobby: seconds per turn (3–15), AI or host judging, and category source (built-in bank, AI-generated, or your own list with one category per line).

## Customizing

- **Categories:** edit `js/categories.js`.
- **Strikes, player limits, timings:** see `new Engine({...})` and `DURATION` in `js/host.js`.
- **Referee strictness:** edit the `SYSTEM` prompt in `api/judge.js`.

## Testing alone

- Open `https://your-app.vercel.app/?dev` to start with only 1+ players.
- Open `play.html?room=XXXX` in several browser tabs. Each tab counts as a separate player.
- Run the engine tests with `npm test` (Node 18+, no dependencies).

## Troubleshooting

- **A phone can't connect.** Set up the relay server first (see 「Wi-Fi 連不上？」 above); it fixes almost every case. When a phone gives up, its error message says which part failed:
  - 「Wi-Fi 擋住了手機之間的連線」: the direct path is blocked. The relay fixes this.
  - 「連不上配對伺服器」: the network blocks PeerJS's matchmaking server. Switching that phone to mobile data fixes it.
- **Testing the relay:** add `?relay=1` to the host or phone URL to force all traffic through the relay.
- **The host page was refreshed.** The game state is lost and a new room code appears, so phones have to scan again. Don't refresh during a game; the page warns you before it lets you.
- **A phone dropped out mid-game.** It reconnects automatically. If the tab was closed, rejoin with the **same name** to get your seat back.
- **Rate limits:** new accounts start at Tier 1, about 50 requests per minute per model. The game stays inside that, but with 8 fast players fewer answers get pre-checked, so some verdicts take about a second instead of being instant. Buying **US$40 of credit in total** moves you to Tier 2, about 1000 requests per minute, and the problem basically disappears. The lobby shows your current limit.
- **Before game night:** open the lobby and check for 「✅ AI 裁判正常」. If it shows ❌, the message tells you exactly what to fix.
- **Cost:** each check is one short Claude call, a fraction of a US cent on Haiku. Pre-checking adds a few calls per turn. Set a monthly spend limit in the Anthropic console. The API only accepts requests from your own site's origin, but that's light protection, not real security.

## Files

```
index.html        host / big screen
play.html         phone controller
css/style.css
js/engine.js      game rules (pure, unit-tested)
js/host.js        host: clock, networking, AI calls, UI
js/play.js        phone UI + reconnect
js/categories.js  built-in category bank
js/puffer.js      the pufferfish 🐡
js/sfx.js         sound effects (Web Audio)
js/shared.js      PeerJS config + helpers
api/judge.js      POST answer → pass / fail / unsure
api/category.js   POST → 8 fresh categories
tests/            node:test unit tests
```
