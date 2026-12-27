# Discovery note: Dellivery NDR Rescue

## 1. The problem in numbers
About 18% of COD shipments fail on the first attempt. Each failure that ends in RTO costs the brand ₹150 to ₹200. The 40-person NDR desk in Gurugram calls customers from a spreadsheet and reaches about 35% of them, usually after the courier has already marked the shipment for return. Brands are leaving over RTO rates (31% on pilot brands today).

## 2. Users
| User | What they need |
|---|---|
| End customer (north: Hinglish and Hindi script, Tamil Nadu: Tamil, some English) | Fix the delivery in one short chat, in their language, without being pushed. |
| NDR desk agent (Fatima's team) | See every conversation, jump in, and only handle the cases the assistant cannot. |
| Ops head (Ritu) | Rescued count, time to resolve, and cost per rescued shipment she can defend to finance. |
| Courier | A clean re-attempt on the next run, never the same shipment twice. |
| Brand | Lower RTO, no unauthorised promises made in its name. |

## 3. Today's process
NDR arrives, an agent calls from a spreadsheet, writes the outcome back by hand, and the TMS updates later than the courier's run. Pain points: late contact, 35% reach, no language match, address fixes without a pincode check, and one past incident of a retried write double-booking a courier.

## 4. What we build (pilot)
Poll the TMS for NDRs (the webhook drops events, so polling stays on) and start the right conversation per failure reason on a WhatsApp-style web chat. The assistant collects the outcome, reads it back, and writes to the TMS only after the customer says yes. Every action is idempotent. The ops console shows live conversations, the per-shipment timeline, takeover, and metrics.

| Failure reason | Conversation | TMS write-back |
|---|---|---|
| Not reachable, later delivery | New day (today to +3, no Sunday) and slot | Re-attempt |
| Address issue | House number, landmark, 6-digit pincode, serviceability check | Address update |
| COD not ready | Offer online payment | Switch to prepaid, payment link |
| Refused or "never ordered" | Confirm once, do not argue | RTO |
| Silence | One reminder, then the ops team | Nothing |
| STOP | One confirmation, never message again | Opt-out |

## 5. Success metrics
Pilot targets from the brief. These are targets, not results.

| Metric | Definition | Target |
|---|---|---|
| RTO rate | RTO shipments / NDR shipments on pilot brands | 31% to under 24% |
| Re-attempt success | Re-attempts we booked that were delivered / re-attempts booked | Over 70% |
| Median time to resolve | Failed attempt to confirmed write-back | Under 2 hours |
| Cost per rescued shipment | (messages + LLM + voice) / rescued shipments | Under ₹10 |

Measured today: outcome accuracy on the 300 sample conversations (`npm run eval`), currently 300/300, and a modelled ₹1.5 per rescued shipment (₹0.35 per WhatsApp utility message, LLM calls only on fallback). Real RTO rate and delivery success need the courier's delivery feed, which the sandbox does not provide.

## 6. Scope and trade-offs
**In scope:** TMS client (retries, backoff, per-key rate limit, pagination, idempotent writes with verify-after-failure), reason-specific conversations in English, Hindi, Hinglish and Tamil with native-script replies, write-back and per-shipment timeline, ops console with filters, takeover and metrics, PII masking, STOP, per-brand tone, allowed actions and languages, eval harness, outbound voice call after the reminder (Twilio, optional).

**Out of scope:** real WhatsApp Business API onboarding (templates and Meta approval take weeks; the web chat uses the same message contract), payment collection (the TMS owns the link), courier routing, refunds or discounts of any kind.

**Trade-offs we chose**
1. **Rules first, LLM as fallback.** Dates, addresses, pincodes and consent drive money and courier trips, so they are deterministic and testable. The LLM only classifies messages the rules cannot place, sees masked text, and never writes customer-facing text. Cost: wider paraphrase coverage needs the LLM or more rules.
2. **Read-back before every write.** One extra turn per case, in exchange for no wrong reschedules.
3. **Opt-out is per shipment in the sandbox** (all sandbox customers share one phone number); set `OPTOUT_SCOPE=phone` in production.
4. **Reminder timing is configurable** (30 minutes, then 2 hours to escalate) and eval conversations are exempt.

## 7. Risks
| Risk | Mitigation |
|---|---|
| TMS 500s, timeouts, 429 | Retry with backoff, honour Retry-After, 27 requests per minute per key |
| Lost response on a write that succeeded | One Idempotency-Key per logical write, reused by every retry, then a GET to verify before telling the customer it failed |
| Wrong reschedule | Read-back, window check (today to +3, no Sunday), nothing written before YES |
| Customer data in third-party logs | Phones, pincodes, numbers and names masked before any LLM call and in logs |
| False promises | All customer text is fixed templates; discount and refund asks get a no-promise reply |
| Language errors | Script and vocabulary detection per message; three unclear turns hand off to a person |
| Messaging someone who said STOP | TMS opt-out call, local block, and the human reply endpoint refuses |

## 8. Week-1 measurement plan (real rollout)
- **Day 1:** NDR to first message latency (target under 30 minutes), message delivery rate, reply rate by language and brand.
- **Days 1 to 3:** outcome accuracy audit, 100 conversations per language read by the desk; count of wrong write-backs (target zero) and double bookings (zero).
- **Daily:** rescued %, handoff rate and reasons, median time to resolve, opt-out rate (a spike means our messages annoy), cost per rescued shipment.
- **End of week:** re-attempt success from the courier feed, and RTO rate against a matched control group of NDRs we did not contact. That control group is the only honest way to claim a drop from 31%.
