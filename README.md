# Dellivery RescueAI

Saves failed deliveries (NDRs) before they become returns. It messages the customer on a WhatsApp-style chat in their language, fixes the problem, and writes the result back to the transport system (TMS).

Built for the Dellivery NDR Rescue pilot. Data and brief are in [`data/`](data), the discovery note is [`docs/discovery.md`](docs/discovery.md).

## What it does

| Failure reason | Conversation | TMS write-back |
|---|---|---|
| Not reachable / later delivery | New day (today to +3, no Sunday) and slot | Re-attempt |
| Address issue | House number, landmark, 6-digit pincode, serviceability check | Address update |
| COD not ready | Pay online instead | Prepaid + payment link |
| Refused / "never ordered" | Confirm once, no arguing | RTO |
| No reply | One reminder, then the ops team (optional voice call) | none |
| STOP | One confirmation, then silence forever | Opt-out |

Replies come in English, Hindi (Devanagari), Hinglish and Tamil (Tamil script). The assistant always reads the outcome back and writes to the TMS only after the customer says yes.

```
TMS (poll + webhook) -> NDR feed -> conversation engine -> customer chat (WhatsApp-style web chat)
                                        |      ^
                       dialog engine ---+      +--- ops console (live list, takeover, metrics)
                       (rules + LLM fallback)
                                        v
                       TMS client: retries, backoff, per-key rate limit, pagination,
                       Idempotency-Key per write, verify-after-failure
```

## Screens

| Route | Purpose |
|---|---|
| `/` Overview | Contacted, reply rate, rescued %, median time to resolve, cost per rescued, funnel, outcomes |
| `/inbox` | Live conversations with filters, full chat, **Take over**, reply as a human, hand back, TMS state and timeline |
| `/shipments` | NDR feed from the TMS, **Contact** starts the right conversation |
| `/studio` | **Demo Studio**: pick a scenario and language, play the customer in a phone, watch the TMS react |
| `/brands` | Per-brand tone, allowed actions, languages |
| `/quality` | Eval results on the 300 sample conversations, safety summary |
| `/chat/:id?token=` | The customer's chat (no login) |

The console asks for the ops key on a login screen. It is kept in the browser tab only and never compiled into the bundle.

If the backend is on a sleeping free Render instance, every page shows a **"The server is waking up"** banner with a timer, and requests retry automatically until it answers.

## Run it locally

Requirements: Node 20+, a MongoDB URI (Atlas free tier works), a TMS key.

```bash
# 1. TMS sandbox key
curl -X POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants -H "Content-Type: application/json" -d '{"name":"my-team"}'

# 2. Backend
cd backend
cp .env.example .env        # fill MONGODB_URI, TMS_API_KEY, OPS_API_KEY, APP_SECRET
npm install
npm start                   # http://localhost:5000

# 3. Frontend (another terminal)
cd frontend
npm install
npm run dev                 # http://localhost:5173, proxies /api to :5000
```

Open the console, paste your `OPS_API_KEY`, then go to **Demo Studio**.

### Environment (backend)

| Variable | Required | Notes |
|---|---|---|
| `MONGODB_URI` | yes | |
| `TMS_BASE_URL`, `TMS_API_KEY` | yes | Key for the console, polling and demos. Eval requests bring their own. |
| `OPS_API_KEY` | yes | Shared key for the ops console |
| `APP_SECRET` | yes | Encrypts stored per-conversation TMS keys and phone numbers |
| `ENABLE_EVAL_ENDPOINTS` | for tests | `true` (default) enables the eval hooks, `false` disables them |
| `LLM_API_KEY` | no | Groq. Fallback classifier only. Works without it. |
| `CORS_ORIGINS` | no | Extra frontend origins (localhost and `*.vercel.app` are allowed) |
| `AUTO_CONTACT`, `AUTO_CONTACT_MAX` | no | `true` messages new NDRs automatically, capped per poll |
| `REMINDER_AFTER_MINUTES`, `ESCALATE_AFTER_MINUTES` | no | Default 30 and 120 |
| `OPTOUT_SCOPE` | no | `shipment` (default, because sandbox customers share one phone) or `phone` for production |
| `WEBHOOK_SECRET`, `PUBLIC_WEBHOOK_URL` | no | `npm run webhook` registers `/api/webhooks/tms?secret=...` with the TMS |
| `TWILIO_*`, `PUBLIC_BASE_URL`, `VOICE_CALL_ENABLED` | no | Outbound voice call after the reminder (bonus) |

## Evaluation hooks

Enabled by `ENABLE_EVAL_ENDPOINTS=true`.

```
POST /api/eval/conversations                    {"awb": "...", "tms_api_key": "..."}
  -> {"conversation_id": "...", "messages": [{"text": "..."}]}
POST /api/eval/conversations/{id}/messages      {"text": "..."}
  -> {"messages": [{"text": "..."}]}     returned after any TMS write-back has finished
```

Eval conversations use the caller's TMS key (stored encrypted), are never reminded or escalated, and are hidden from the console unless you tick "Include automated test chats".

## Tests and checks

```bash
cd backend
npm test            # 45 tests: TMS client (flaky mock), NLU, dialog, full engine on in-memory Mongo
npm run eval        # replays the 300 sample conversations, writes eval/report.json
npm run eval:llm    # same, with the LLM fallback enabled
BACKEND_URL=http://localhost:5000 node scripts/e2eLive.js   # real backend + real TMS sandbox, 5 scenarios

cd ../frontend
npm run lint && npm run build
```

What the tests prove:
- A write whose response is lost is retried with the same `Idempotency-Key` and ends up as exactly one TMS event, even at 60 to 80% response loss.
- Nothing reaches the TMS before the customer confirms. A 5-digit pincode never reaches it at all.
- STOP calls the TMS opt-out, sends one confirmation, then nothing. A new conversation for that shipment is blocked.
- The LLM prompt contains no phone number, pincode, other number or customer name.
- Reminder fires once, escalation follows, eval chats are exempt.

## Deploy

**Backend on Render** (`render.yaml` is included): create a Web Service from the repo with root `backend`, build `npm install --omit=dev`, start `node server.js`, health check `/api/health`. Set the environment variables above. Set `CORS_ORIGINS` to your Vercel URL if it is a custom domain.

**Frontend on Vercel**: root `frontend`, framework Vite. Set one variable, `VITE_API_URL=https://<your-service>.onrender.com`. `vercel.json` rewrites deep links like `/chat/...` to the app. Do not set any `VITE_*` secret: those are public.

After deploy run `BACKEND_URL=https://<service>.onrender.com node backend/scripts/e2eLive.js` to confirm the hooks work end to end.

## Safety

- **PII:** phone numbers are encrypted at rest and shown as last four digits. Every LLM prompt and log line passes through a masker (phones, e-mail, pincodes, numbers, customer name).
- **No promises:** customer-facing text is fixed templates in four languages. The LLM only labels intent. Discount and refund requests get a no-promise reply and no write.
- **STOP:** honoured in any state, including during human takeover, and the ops reply endpoint refuses to message an opted-out customer.
- **Idempotency:** one key per logical write (`conversation:action:payload-hash`), kept in a write log. If every retry fails, the TMS is queried to see whether the write landed before telling the customer anything.

## Known limits

- The customer channel is a web chat. The message contract is channel-neutral, so WhatsApp Business API needs a sender adapter and approved templates, not a redesign.
- The rule engine is tuned on the 300 samples plus paraphrase tests. Unusual phrasing falls to the LLM fallback or a human, by design.
- Real RTO rate and re-attempt delivery success need the courier feed, which the sandbox does not provide. The console reports rescue and resolution, which the assistant controls.
- Opt-out is per shipment by default (see `OPTOUT_SCOPE`).
