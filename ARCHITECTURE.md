# Architecture

Dellivery RescueAI reads failed-delivery events (NDRs) from the Dellivery TMS, talks to the customer on a WhatsApp-style web chat in their language, writes the agreed outcome back to the TMS, and shows everything in an ops console.

## Diagram

```mermaid
flowchart LR
  TMS[(Dellivery TMS sandbox)]
  subgraph Backend [Express backend on Render]
    SYNC[ndrSync: poll + webhook]
    CLIENT[TMS client: rate limit, retry, backoff, pagination, Idempotency-Key]
    ENGINE[conversationEngine]
    DIALOG[dialog.js state machine + nlu.js rules]
    LLM[llm.js optional classifier, PII-masked]
    SCHED[scheduler: poll, reminder, escalate, voice]
    OPSAPI[/api/ops/* ops key or demo token/]
    EVALAPI[/api/eval/* test hooks/]
    CHATAPI[/api/chat/:id/]
  end
  DB[(MongoDB)]
  CHAT[Customer web chat /chat/:id]
  CONSOLE[Ops console React]
  TWILIO[Twilio voice, bonus]

  TMS -- "GET /v1/ndr, webhook ndr.created" --> SYNC
  SYNC --> DB
  SYNC --> ENGINE
  CHAT <--> CHATAPI --> ENGINE
  EVALAPI --> ENGINE
  ENGINE --> DIALOG
  DIALOG -. "only if rules fail" .-> LLM
  ENGINE --> CLIENT -- "reattempt, address, payment-mode, rto, opt-out" --> TMS
  ENGINE --> DB
  SCHED --> ENGINE
  SCHED --> TWILIO
  CONSOLE <--> OPSAPI --> DB
  OPSAPI --> ENGINE
```

## Request flow for one shipment

1. `ndrSync` pulls open NDRs page by page (poll, plus the `ndr.created` webhook because the TMS drops events). Rows go into the `ndr_feed` collection. Phone numbers are stored encrypted.
2. A conversation starts (ops "Contact", auto-contact, or `POST /api/eval/conversations`). The opening message depends on the failure reason and the customer's language.
3. Each customer message goes through `handleCustomerMessage`. It takes a per-conversation lock, so the same message sent twice at once is processed once.
4. `nlu.js` classifies the message with rules. Only if the rules cannot place it, `llm.js` is asked for an intent label. The LLM never writes customer-visible text.
5. `dialog.js` runs the state machine: collect, read back, wait for YES, write, confirm. Nothing is written to the TMS before the customer confirms.
6. The engine writes to the TMS through the client, records a `WriteLog` row and `TimelineEvent` rows, and returns the replies.
7. The scheduler sends one reminder after `REMINDER_AFTER_MINUTES` of silence, escalates to a human after `ESCALATE_AFTER_MINUTES`, and optionally places one Twilio call.

## Data model (MongoDB)

| Collection | Key fields | Purpose |
|---|---|---|
| `ndr_feed` | tenant, ndrId (unique with tenant), awb, brand, reasonCode, attemptNo, paymentMode, codAmount, phoneEnc, phoneHash, conversation | Local copy of the TMS feed for the ops list |
| `conversations` | awb, tenant, source, ndr snapshot, status, outcome, language, optedOut, state (dialog), phoneEnc, keyEnc, chatToken, timing fields, humanTakeover, cost, voice* | One per contact attempt |
| `messages` | conversation, sender (CUSTOMER, AGENT, HUMAN, SYSTEM), kind, text | Chat transcript |
| `timelineevents` | awb, conversation, type, detail, actor, at | Per-shipment audit trail (M4). No phone numbers or full addresses |
| `writelogs` | key (unique Idempotency-Key), kind, payload, status, attempts, reconciled | Every TMS write, so a retry replays the same key |
| `optouts` | tenant, awb, phoneHash | STOP list, checked before any new conversation |
| `brandconfigs` | brand, tone, allowedActions, languages, reminderAfterMinutes | Per-brand config (G2) |

`conversations.status`: ACTIVE, RESOLVED, OPTED_OUT, HANDED_OFF, CLOSED.
`conversations.outcome`: RESCHEDULED, ADDRESS_UPDATED, PREPAID_SWITCHED, RTO_CONFIRMED, OPTED_OUT, CLOSED_ABUSE, NO_REPLY_ESCALATED, HUMAN_RESOLVED.

## Reliability against a flaky TMS

- Rate limit: sliding window per API key, 27 requests per 60 s (the TMS allows 30). `429 Retry-After` is honoured.
- Retries: up to 5 on 5xx and network errors, exponential backoff capped at 4 s. A 4xx such as 422 is surfaced, not retried.
- Pagination: `listAllNdrs` walks every page and de-duplicates.
- Idempotency: each write carries an `Idempotency-Key` stored in `writelogs` before the call. A retry after a lost response replays the same key, so a re-attempt is booked once. If the outcome is still unknown after all retries, the engine reads the shipment back from the TMS and, if the change is there, marks the write reconciled instead of writing again. A write already marked SUCCESS in `writelogs` is never sent twice.
- Covered by `tests/tmsClient.test.js` and the "lost TMS responses never double-book" test in `tests/engine.test.js`.

## Safety

- PII: `lib/pii.js` masks phones, e-mails, ID numbers, pincodes and names. The LLM sees an aggressively masked string (every number removed). Logs use the same masking.
- Phones and per-conversation TMS keys are encrypted with AES-256-GCM (`lib/crypto.js`, key from `APP_SECRET`).
- Replies come from templates (`agent/replies.js`). A test asserts no template promises a refund, discount or free delivery.
- "STOP" (and its Hindi, Hinglish and Tamil forms) writes an opt-out to the TMS, sends one confirmation, then the agent stays silent and no new conversation starts for that customer.
- The ops API accepts two credentials. Staff send `x-ops-api-key` (full access). Judges and visitors press "Continue as demo user", which calls `POST /api/auth/demo` and receives an HMAC-signed 12-hour token sent as `x-demo-token`. Demo sessions are capped at 40 conversations and 6 syncs per hour, and 30 sessions per IP per hour. `DEMO_LOGIN=false` turns this off. Neither credential is in the bundle. The customer chat link carries an unguessable token.

## Trade-offs

| Decision | Why | Cost |
|---|---|---|
| Rules first, LLM as fallback classifier only | Deterministic, testable, cheap (₹0 per message for rules), no hallucinated promises | Rules need maintenance for new phrasing. Hidden conversations may hit the LLM path or `UNKNOWN` |
| Confirm before every write | A wrong reschedule is costly and hard to undo | One extra turn per conversation |
| Templates for replies, not generated text | Guarantees no refund or discount language and consistent multilingual output | Less natural than free generation |
| Web chat instead of WhatsApp Business API | Needs no approval or number; matches the brief | Not a real WhatsApp channel |
| Poll plus webhook | The TMS drops webhook events, polling is the safety net | Extra TMS requests against a 30/min limit |
| MongoDB with a `WriteLog` before each call | Survives a crash between "sent" and "recorded" | One more write per action |
| One shared staff key plus a rate-limited demo token | Judges can try it without a secret, staff keep full access | No per-user audit or roles. Next step is real auth |
| Free-tier hosting (Render + Vercel) | Free and public | Cold start of about a minute. The frontend shows a "waking up" banner and retries |

## Code map

```
backend/src
  app.js                 routes and CORS
  agent/                 nlu.js, dialog.js, replies.js, brands.js, llm.js, voiceScript.js
  services/              conversationEngine.js, ndrSync.js, scheduler.js, voiceCall.service.js
  tms/client.js          rate limiter, retry, pagination, idempotent writes
  controllers/           ops, eval, chat, voice
  middleware/ops.Auth.js ops key and demo-token auth, demo quotas
  models/                conversation, message, timeline, support (WriteLog, OptOut, BrandConfig, Ndr)
  lib/                   pii, crypto, time, log
  eval/harness.js        offline eval on the 300 sample conversations
frontend/src
  pages/                 Landing, Overview, Inbox, Shipments, Studio, Brands, Quality, Login, ChatPage
  components/            Shell, ChatWindow, VoiceCall, Timeline, WakeBanner, Logo, ui
  styles/                tokens, base, components, app, pages, studio, chat, landing (see BRAND.md)
```
