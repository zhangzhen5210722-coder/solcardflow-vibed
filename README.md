# SolCardFlow — Cross-Chain Solana Virtual Card Spend Guard & Telegram Bot

Built for the **Vibed `$25,000` Solana Hackathon** (Tracks: **Cards** & **Bring Users to Solana**).

- **Live App:** https://zhangzhen5210722-coder.github.io/solcardflow-vibed/
- **White-Labels Integrated:** Vibed White-Label Cards API v1 (`https://vibed.cards/api/v1`) + White-Label Telegram Virtual Card Bot (`bot/telegram_card_bot.mjs`)

## Real Verified Vibed Sandbox Execution Proof (`sandbox_proof.json`)

Executed live against `https://vibed.cards/api/v1` using a server-side `vbd_test_...` sandbox key (zero API keys committed or exposed to the browser):

1. **Solana USDC Checkout Creation (`POST /api/v1/payments`):** `pay_test_bk0sqec0v2fv` (`$25.00` virtual card, `pay_amount: 36.10 USDC`, `pay_network: solana`)
2. **Sandbox Payment Settlement (`POST /api/v1/sandbox/payments/pay_test_bk0sqec0v2fv/pay`):** `status: "completed"` → issued virtual card **`card_test_online_abwjkigym7`** (`last4: "7101"`, `expiry: "12/29"`, `balance_usd: 25`)
3. **Approved & Declined Spend Guard Transactions (`POST /api/v1/sandbox/cards/card_test_online_abwjkigym7/transactions`):**
   - `tx_test_1gc9xiqd5c`: `+$25.00` Top up (`success`)
   - `tx_test_ep0y3tzqgc`: `-$12.50` `OPENAI API` (`success`, remaining balance `$12.50`)
   - `tx_test_hpecqf3yzt`: `-$320.00` `UNVERIFIED VENDOR` (`declined`, balance preserved at `$12.50`)
4. **Live Card Freeze & Unfreeze Controls:**
   - `POST /api/v1/cards/card_test_online_abwjkigym7/freeze` → `status: "frozen"`
   - `POST /api/v1/cards/card_test_online_abwjkigym7/unfreeze` → `status: "active"`
5. **Production Cloudflare Workers Edge Backend (`worker/src/index.ts`):** Built with **Hono.js** for zero-idle-cost edge execution—holds `VIBED_API_KEY` and `VIBED_WEBHOOK_SECRET` strictly server-side, proxies `GET /api/pricing`, creates customer Solana USDC checkouts (`POST /api/payments`), and receives `POST /webhooks/vibed` with constant-time WebCrypto HMAC-SHA256 `X-Vibed-Signature` verification, event-ID deduplication, and **real-time auto-freeze (`POST /api/v1/cards/{id}/freeze`)** whenever a `card.transaction` breaches the daily cap or blocked-merchant policy.
6. **Telegram Virtual Card Bot (`bot/telegram_card_bot.mjs`):** Supports `/pricing`, `/cards`, `/newcard`, `/topup`, `/freeze`, `/codes`, and `/wallet` (Apple Pay / Google Pay `wallet_link`).

## License
MIT
