<div align="center">

<img src="frontend/public/rescue/logo.svg" alt="RescueAI" height="56">

### Give missed deliveries a second chance.

An AI assistant that talks to customers right after a failed delivery (NDR), fixes the problem in their language, and updates the courier's transport system, but only after the customer says yes.

[![Live demo](https://img.shields.io/badge/live%20demo-try--rescueai.vercel.app-FA5021?style=for-the-badge&logo=vercel&logoColor=white)](https://try-rescueai.vercel.app)
[![API health](https://img.shields.io/badge/API-onrender.com-20211F?style=for-the-badge&logo=render&logoColor=white)](https://dellivery-rescueai.onrender.com/api/health)

![Node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/express-5-000000?logo=express&logoColor=white)
![React](https://img.shields.io/badge/react-19-61DAFB?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/vite-8-646CFF?logo=vite&logoColor=white)
![MongoDB](https://img.shields.io/badge/mongodb-atlas-47A248?logo=mongodb&logoColor=white)
![Tests](https://img.shields.io/badge/tests-54%20passing-2E7D32)
![Eval](https://img.shields.io/badge/eval-300%2F300-2E7D32)
![Languages](https://img.shields.io/badge/replies-EN%20%C2%B7%20HI%20%C2%B7%20Hinglish%20%C2%B7%20TA-FA5021)

<br>

<img src="docs/images/landing.png" alt="RescueAI landing page" width="900">

</div>

> The first run on a free Render instance can take 30 to 60 seconds to wake up. The site shows a "server is waking up" banner and retries by itself.

---

## What is this?

Online stores in India ship a lot of cash-on-delivery (COD) parcels. About **18% fail on the first attempt**: the customer was out, gave a bad address, had no cash, or refused. A failed attempt is called an **NDR** (non-delivery report). If nobody fixes it, the parcel goes back to the seller (**RTO**, return to origin), which costs the brand ₹150 to ₹200.

Today a 40-person desk calls customers from a spreadsheet and reaches about 35% of them, often after the courier has already marked the parcel for return.

**RescueAI replaces that first call.** It reads each NDR from Dellivery's transport management system (TMS), starts a short chat with the customer in English, Hindi, Hinglish or Tamil, agrees a fix, reads it back, and writes it to the TMS once the customer confirms. Staff watch every chat in an ops console and can take over at any moment.

This repository is the submission for the **Dellivery NDR Rescue** challenge. The brief and sample data are in [`data/`](data), and the discovery note is [`docs/discovery.md`](docs/discovery.md).

## Try it in 60 seconds

1. Open **[try-rescueai.vercel.app](https://try-rescueai.vercel.app)** and press **Try the live demo**. This signs you in as a demo user. You need no key.
2. In **Demo Studio**, pick a scenario (for example *Later delivery*) and a language, then press **Start conversation**.
3. Play the customer by tapping the suggested replies, or type your own. Press **Call the customer** to try the simulated voice call (Chrome or Edge).
4. Watch the right-hand panel. The resolution steps tick off, and the **Transport system** card changes only after you confirm.
5. Open **Inbox**, **Overview** and **Quality and safety** to see the staff side.

<div align="center">
<img src="docs/images/studio.png" alt="Demo Studio: a customer reschedules a delivery and the transport system updates" width="900">
<br><sub>Demo Studio. The customer asks for a new day, confirms, and the TMS shows "Reattempt requested".</sub>
</div>

## How it works

```mermaid
flowchart LR
  A([Delivery fails]) --> B[NDR appears in the TMS]
  B -->|poll + webhook| C[RescueAI reads the NDR]
  C --> D[Opening message in the customer's language]
  D --> E{Customer replies}
  E -->|picks a fix| F[Read the outcome back]
  F -->|YES| G[(Write to TMS<br/>idempotent)]
  F -->|changes mind| E
  E -->|STOP| H[Opt-out, then silence]
  E -->|silence| I[One reminder, then the ops team]
  G --> J([Timeline updated, courier re-attempts])
```

One conversation per failure reason:

| Failure reason | What the assistant does | TMS write-back |
|---|---|---|
| Not reachable / later delivery | Offers a day (today to +3, no Sunday) and a slot | Re-attempt |
| Address issue | Collects house number, landmark and a 6-digit pincode, checks serviceability | Address update |
| COD not ready | Offers to pay online instead | Prepaid and payment link |
| Refused / "never ordered" | Confirms once, does not argue | RTO |
| No reply | One reminder, then hands to the ops team (optional voice call) | none |
| STOP | One confirmation, then never messages again | Opt-out |

### The write is always confirmed first

```mermaid
sequenceDiagram
  autonumber
  participant C as Customer
  participant R as RescueAI
  participant T as Dellivery TMS
  R->>C: Which day and time suits you?
  C->>R: Day after tomorrow, evening
  R->>C: Please confirm: re-attempt on Tue 29 Dec, evening. Reply YES.
  C->>R: Yes
  R->>T: POST /reattempt (Idempotency-Key: conv:reattempt:...)
  T--xR: response lost (flaky TMS)
  R->>T: retry, same Idempotency-Key
  T-->>R: 200, booked once
  R->>C: Done. The courier will re-attempt on Tue 29 Dec.
```

## Architecture

```mermaid
flowchart TB
  subgraph Customer side
    CHAT[Web chat /chat/:id<br/>WhatsApp-style]
    VOICE[Simulated voice call<br/>browser speech]
  end
  subgraph Staff side
    CONSOLE[Ops console<br/>Overview, Inbox, Shipments, Studio]
  end
  subgraph Backend [Express backend on Render]
    ENGINE[Conversation engine<br/>per-conversation lock]
    NLU[nlu.js rules]
    LLM[LLM fallback<br/>PII-masked, labels only]
    TPL[replies.js<br/>fixed templates, 4 languages]
    CLIENT[TMS client<br/>retry, backoff, rate limit,<br/>pagination, idempotency]
    SCHED[Scheduler<br/>poll, remind, escalate]
  end
  DB[(MongoDB Atlas)]
  TMS[(Dellivery TMS)]
  CHAT --> ENGINE
  VOICE --> ENGINE
  CONSOLE --> ENGINE
  ENGINE --> NLU -.->|only if rules fail| LLM
  ENGINE --> TPL
  ENGINE --> CLIENT --> TMS
  TMS -->|NDR feed, webhook| SCHED --> ENGINE
  ENGINE --> DB
```

More detail, the data model and the trade-offs are in [ARCHITECTURE.md](ARCHITECTURE.md).

### Design choices

- **Rules first, LLM second.** `nlu.js` classifies each message with rules. Only when the rules cannot place it does `llm.js` ask a model (Groq) for an intent label. The model sees a masked string with every number removed.
- **Customer text is never generated.** Every reply is a fixed template in four languages, so the assistant cannot promise a refund, a discount or a delivery it has not booked.
- **No write before YES.** The assistant collects, reads back, and writes only after the customer confirms.
- **Exactly-once writes.** Each logical write has one stable `Idempotency-Key`, stored in a `WriteLog` before the call. If every retry fails, the TMS is read back to see whether the write landed.
- **Human always in reach.** Staff can take over, reply as a human, and hand back. STOP is honoured even during a takeover.

## Screens

<div align="center">
<img src="docs/images/overview.png" alt="Ops console overview" width="900">
<br><sub>Overview: who needs the team, contacted, reply rate, recovered, time to resolve, cost, funnel and outcomes.</sub>
</div>

<br>

| Route | Purpose |
|---|---|
| `/` | Landing page: the problem, how it works, an interactive sample chat |
| `/app` | Overview: priorities, KPIs, funnel, outcomes, 14-day trend |
| `/app/inbox` | Live conversations, full chat, **Take over**, transport state, timeline |
| `/app/shipments` | Failed deliveries from the TMS. **Contact** starts the right conversation |
| `/app/studio` | **Demo Studio**: play the customer on a phone and watch the TMS update |
| `/app/brands` | Per-brand tone, allowed actions, languages |
| `/app/quality` | Eval results on the 300 sample conversations, how safety works |
| `/chat/:id?token=` | The customer's chat. Needs no login |

Old console URLs (`/inbox`, `/studio`, `/shipments`, `/brands`, `/quality`) redirect to `/app/...` with the query kept. `/app/studio?demo=1` opens a demo session by itself, and `?scenario=ADDRESS_ISSUE&lang=Hindi` preselects a scenario.

**Login.** Anyone can press **Continue as demo user**. It issues a signed 12-hour session (HMAC, no ops key) limited to 40 new conversations and 6 feed syncs per hour, and 30 sessions per IP per hour. Staff can sign in with the ops key for full access. Neither credential is compiled into the bundle. Set `DEMO_LOGIN=false` to turn demo access off.

**Simulated voice call.** Press **Call the customer** in Demo Studio. The assistant speaks, then the mic opens by itself. A level meter shows the browser is hearing you, and your words appear as you speak. It needs Chrome or Edge and microphone permission. Hindi and Tamil are spoken only if the device has that voice, otherwise they show as captions. The call goes through the same engine as the chat. The real Twilio call (`VOICE_CALL_ENABLED`) is optional and off by default.

## Evaluation hooks

The automated grader talks to these two endpoints (enabled by `ENABLE_EVAL_ENDPOINTS=true`, which is the default).

```bash
# Start a conversation for a shipment
curl -X POST https://dellivery-rescueai.onrender.com/api/eval/conversations \
  -H "Content-Type: application/json" \
  -d '{"awb": "DLV8877100082", "tms_api_key": "<your sandbox key>"}'
# -> {"conversation_id": "...", "messages": [{"text": "Hi Pooja, ..."}]}

# Send a customer message
curl -X POST https://dellivery-rescueai.onrender.com/api/eval/conversations/<id>/messages \
  -H "Content-Type: application/json" \
  -d '{"text": "Please deliver tomorrow evening"}'
# -> {"messages": [{"text": "Please confirm: re-attempt on ..."}]}
```

The reply comes back after any TMS write-back has finished. Eval conversations use the caller's TMS key (stored encrypted), are never reminded or escalated, and are hidden from the console unless you tick "Include automated test chats".

### Calling the TMS safely

All TMS access goes through one client. A write is a single call, and retries reuse the same key:

```js
const { getTmsClient } = require('./tms/client');

const tms = getTmsClient();
await tms.reattempt(
  'DLV8877100082',
  { date: '2026-12-29', slot: 'evening' },
  { apiKey, idempotencyKey: `${conversationId}:reattempt:2026-12-29:evening` }
);
// 429 honours Retry-After, 5xx and network errors retry with backoff,
// the same key means the TMS books it once even if the response was lost.
```

## Run it locally

Requirements: Node 20+, a MongoDB URI (Atlas free tier works), and a TMS sandbox key.

```bash
# 1. Get a TMS sandbox key
curl -X POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants \
  -H "Content-Type: application/json" -d '{"name":"my-team"}'

# 2. Backend
cd backend
cp .env.example .env     # fill MONGODB_URI, TMS_API_KEY, OPS_API_KEY, APP_SECRET
npm install
npm start                # http://localhost:5000

# 3. Frontend (second terminal)
cd frontend
npm install
npm run dev              # http://localhost:5173, proxies /api to :5000
```

Open the app and press **Continue as demo user**, or sign in with your `OPS_API_KEY`.

### Environment (backend)

| Variable | Required | Notes |
|---|---|---|
| `MONGODB_URI` | yes | |
| `TMS_BASE_URL`, `TMS_API_KEY` | yes | Key for the console, polling and demos. Eval requests bring their own. |
| `OPS_API_KEY` | yes | Staff key for the ops console (full access) |
| `APP_SECRET` | yes | Encrypts stored per-conversation TMS keys and phone numbers, signs demo tokens |
| `DEMO_LOGIN` | no | `true` by default. `false` disables "Continue as demo user" |
| `ENABLE_EVAL_ENDPOINTS` | no | `true` (default) enables the eval hooks |
| `LLM_API_KEY` | no | Groq. Fallback classifier only. Works without it |
| `CORS_ORIGINS` | no | Extra frontend origins (localhost and `*.vercel.app` are allowed) |
| `AUTO_CONTACT`, `AUTO_CONTACT_MAX` | no | `true` messages new NDRs automatically, capped per poll |
| `REMINDER_AFTER_MINUTES`, `ESCALATE_AFTER_MINUTES` | no | Default 30 and 120 |
| `OPTOUT_SCOPE` | no | `shipment` (default, sandbox customers share one phone) or `phone` for production |
| `WEBHOOK_SECRET`, `PUBLIC_WEBHOOK_URL` | no | `npm run webhook` registers `/api/webhooks/tms?secret=...` with the TMS |
| `TWILIO_*`, `PUBLIC_BASE_URL`, `VOICE_CALL_ENABLED` | no | Real outbound voice call after the reminder (bonus) |

Frontend: `VITE_API_URL` (backend URL) and optionally `VITE_SITE_URL` (for absolute Open Graph links). Do not put secrets in `VITE_*` variables, because they are public.

## Tests and checks

```bash
cd backend
npm test            # 54 tests, about 13 s: TMS client, NLU, dialog, auth, full engine on in-memory Mongo
npm run eval        # replays the 300 sample conversations, writes eval/report.json
npm run eval:llm    # same, with the LLM fallback enabled
BACKEND_URL=http://localhost:5000 node scripts/e2eLive.js   # real backend and TMS sandbox, 5 scenarios
node scripts/genSamples.js   # rebuilds the landing page's sample chats from the real engine

cd ../frontend
npm run lint && npm run build
node scripts/genIcons.mjs    # after using a new icon: regenerates src/lib/icons.js
```

What the tests prove:

- A write whose response is lost is retried with the same `Idempotency-Key` and becomes exactly one TMS event, even at 60 to 80% response loss.
- Nothing reaches the TMS before the customer confirms. A 5-digit pincode never reaches it at all.
- STOP calls the TMS opt-out, sends one confirmation, then nothing. A new conversation for that shipment is blocked.
- The LLM prompt contains no phone number, pincode, other number or customer name.
- The reminder fires once, escalation follows, and eval chats are exempt.
- No reply template promises a refund, discount or free delivery.

## Deploy

| Part | Where | Notes |
|---|---|---|
| Backend | Render web service | Root `backend`, build `npm install --omit=dev`, start `node server.js`, health check `/api/health`. [`render.yaml`](render.yaml) is a Blueprint for this. |
| Frontend | Vercel | Root `frontend`, framework Vite, `VITE_API_URL=https://<service>.onrender.com`. `vercel.json` rewrites deep links such as `/chat/...` to the app. |

**If Render does not deploy on push**, the cause is usually its GitHub connection (for example after a repository rename), not the code. `render.yaml` sits at the repository root and is only read when a service was created as a Blueprint. A service created by hand uses its dashboard settings (Root Directory `backend`) and ignores the file.

1. In Render, open Settings, Build and Deploy, Repository, and reconnect to the current repository. Check that the Render GitHub app has access to it. Use **Manual Deploy, Deploy latest commit** to deploy now.
2. Independent of that: copy the service's **Deploy Hook** URL into a GitHub repository secret named `RENDER_DEPLOY_HOOK`. [`.github/workflows/deploy-render.yml`](.github/workflows/deploy-render.yml) then deploys the backend on every push that changes `backend/`. It does nothing until the secret exists.

After a deploy, run `BACKEND_URL=https://<service>.onrender.com node backend/scripts/e2eLive.js` to confirm the hooks work end to end.

## Safety

- **PII.** Phone numbers are encrypted at rest (AES-256-GCM) and shown as the last four digits. Every LLM prompt and log line passes through a masker for phones, e-mail, pincodes, numbers and names.
- **No promises.** Customer-facing text is fixed templates. The LLM only labels intent. Discount and refund requests get a no-promise reply and no write.
- **STOP.** Honoured in any state, including during human takeover. The ops reply endpoint refuses to message an opted-out customer.
- **Idempotency.** One key per logical write, kept in a write log. If every retry fails, the TMS is queried before the customer is told anything.
- **Secrets.** Nothing secret is in the repo or the frontend bundle. `.env` files are git-ignored.

## Repository layout

```
.
├── backend/            Express API, agent, TMS client, scheduler, tests
│   ├── src/agent/      nlu, dialog, replies, brands, llm, voiceScript
│   ├── src/services/   conversationEngine, ndrSync, scheduler, voiceCall
│   ├── src/tms/        client with retry, rate limit, idempotency
│   ├── scripts/        runEval, e2eLive, genSamples, registerWebhook
│   └── tests/          54 tests (node:test)
├── frontend/           React app: landing page, ops console, customer chat
├── data/               Client brief, kickoff transcript, sample NDRs and conversations
├── docs/               discovery.md and README images
├── ARCHITECTURE.md     Diagram, data model, reliability, trade-offs
├── BRAND.md            Colours, type, components, accessibility
└── render.yaml         Render Blueprint for the backend
```

## Feature status

| Req | Status | Notes |
|---|---|---|
| M1 Discovery note | Done | [docs/discovery.md](docs/discovery.md) |
| M2 TMS integration | Done | Retries with backoff, rate limit, pagination, `Idempotency-Key`, read-back after a lost response |
| M3 Conversation agent | Done | Right opening per failure reason, replies in the customer's language, read-back before write, one reminder, polite close on refusal or abuse |
| M4 Write-back and timeline | Done | Reattempt, address, payment mode, RTO, opt-out. Per-shipment timeline |
| M5 Ops console | Done | Inbox with filters, conversation view, human takeover, metrics |
| M6 Safety | Done | PII masked in prompts and logs, no refund or discount promises, STOP opts out |
| G1 Eval harness | Done | `npm run eval` on the 300 samples, with cost per rescued shipment |
| G2 Brand config | Done | Tone, allowed actions, languages per brand |
| Bonus: pincode check | Done | Checked before any address write |
| Bonus: Hindi and Tamil script | Done | Native-script replies |
| Bonus: voice call | Simulated in the browser (live). Real Twilio call needs a purchased number | See Known limits |

Last live check: `node backend/scripts/e2eLive.js https://dellivery-rescueai.onrender.com` passed all five scenarios (English reschedule, Hinglish address, Hindi prepaid, Tamil refusal to RTO, STOP).

## AI usage log

| Tool | Used for | What I did myself |
|---|---|---|
| Kiro | Code development: backend, TMS client, conversation engine, tests, ops console, README and ARCHITECTURE.md drafts | Chose the scope and design, reviewed the code, ran the tests and the live sandbox checks |
| Stitch | UI design for the landing page and ops console | Adapted the designs to the product and wired them to the API |
| ChatGPT | UI assets and debugging help | Applied and verified every fix myself |
## Known limits

- The customer channel is a web chat. The message contract is channel-neutral, so the WhatsApp Business API needs a sender adapter and approved templates, not a redesign.
- The rule engine is tuned on the 300 samples plus paraphrase tests. Unusual phrasing falls to the LLM fallback or a human, by design.
- Real RTO rate and re-attempt success need the courier's delivery feed, which the sandbox does not provide. The console reports rescue and resolution, which the assistant controls.
- The real Twilio voice call needs a purchased phone number. The simulated call needs none.
- Opt-out is per shipment by default (see `OPTOUT_SCOPE`).

## Documentation

| File | Contents |
|---|---|
| [docs/discovery.md](docs/discovery.md) | Problem, users, process, pilot scope, success metrics |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, request flow, data model, reliability, trade-offs |
| [BRAND.md](BRAND.md) | Brand tokens and UI rules |
| [data/](data) | Original brief and sample data |


