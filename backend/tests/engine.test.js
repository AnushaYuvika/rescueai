const test = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { createMockTms } = require('./helpers/mockTms');
const { addDays, istDate, weekday } = require('../src/lib/time');

process.env.LOG_LEVEL = 'silent';
process.env.APP_SECRET = 'test-secret';

let mongod;
let mock;
let tmsServer;
let engine;
let Conversation;
let Message;
let TimelineEvent;
let OptOut;
let keyCounter = 0;

// A weekday offset we can safely use ("tomorrow" or "day after tomorrow")
const today = istDate();
const offset = [1, 2, 3].find((o) => weekday(addDays(today, o)) !== 0);
const phrase = { 1: 'tomorrow', 2: 'day after tomorrow', 3: 'in 3 days' }[offset];
const wantDate = addDays(today, offset);

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('rescue_test'));
  mock = createMockTms({});
  const started = await mock.start();
  tmsServer = started.server;
  process.env.TMS_BASE_URL = started.url;
  process.env.TMS_API_KEY = 'default-test-key';
  engine = require('../src/services/conversationEngine');
  Conversation = require('../src/models/conversation.model');
  Message = require('../src/models/message.model');
  TimelineEvent = require('../src/models/timeline.model');
  ({ OptOut } = require('../src/models/support.models'));
});

test.after(async () => {
  tmsServer?.closeAllConnections?.();
  tmsServer?.close();
  await mongoose.disconnect();
  await mongod?.stop();
});

let seq = 0;
async function begin({ reason = 'CUSTOMER_NOT_REACHABLE', lang = null, name = 'Asha Verma', source = 'ops' } = {}) {
  seq += 1;
  const awb = `E2E${seq}`;
  const ndr = mock.addNdr({ awb, reason_code: reason, customer: { name, phone: '9167021521', preferred_language: lang } });
  const apiKey = `key-${(keyCounter += 1)}`;
  const r = await engine.startConversation(ndr, { apiKey, source });
  const say = async (text) => (await engine.handleCustomerMessage(String(r.conversation._id), text)).messages.map((m) => m.text).join(' | ');
  return { awb, id: String(r.conversation._id), opening: r.messages[0].text, say, ship: () => mock.state.shipments.get(awb), conv: () => Conversation.findById(r.conversation._id) };
}

test('opening message matches the failure reason and the customer language', async () => {
  const a = await begin({ reason: 'ADDRESS_ISSUE', lang: 'en' });
  assert.match(a.opening, /pincode/i);
  const b = await begin({ reason: 'COD_NOT_READY', lang: 'hi' });
  assert.match(b.opening, /[\u0900-\u097F]/);
  assert.match(b.opening, /ऑनलाइन/);
  const c = await begin({ reason: 'CUSTOMER_NOT_REACHABLE', lang: 'ta' });
  assert.match(c.opening, /[\u0B80-\u0BFF]/);
});

test('reschedule: collects, reads back, writes only after YES, and is idempotent', async () => {
  const c = await begin({ lang: 'en' });
  const r1 = await c.say(`I was travelling. Deliver ${phrase} in the evening please`);
  assert.match(r1, /confirm/i);
  assert.equal(c.ship().next_attempt, null, 'nothing may be written before the customer confirms');
  const r2 = await c.say('Yes, correct');
  assert.deepEqual(c.ship().next_attempt, { date: wantDate, slot: 'evening' });
  assert.match(r2, /re-attempt/i);
  const conv = await c.conv();
  assert.equal(conv.status, 'RESOLVED');
  assert.equal(conv.outcome, 'RESCHEDULED');
  // customer sends YES again: no second booking
  const before = mock.state.writeCalls;
  await c.say('Yes, correct');
  assert.equal(mock.state.writeCalls, before);
  assert.equal(c.ship().timeline.filter((t) => t.event === 'REATTEMPT_SCHEDULED').length, 1);
});

test('same message sent twice at once is processed once', async () => {
  const c = await begin({ lang: 'en' });
  await c.say(`Please deliver ${phrase} morning`);
  const [a, b] = await Promise.all([c.say('Yes, correct'), c.say('Yes, correct')]);
  assert.ok(a && b);
  assert.equal(c.ship().timeline.filter((t) => t.event === 'REATTEMPT_SCHEDULED').length, 1);
});

test('lost TMS responses never double-book a re-attempt', async () => {
  const flaky = createMockTms({ lostResponseRate: 0.6, failRate: 0.2, seed: 21 });
  const { server, url } = await flaky.start();
  const prevUrl = process.env.TMS_BASE_URL;
  // new client singleton pointed at the flaky TMS
  delete require.cache[require.resolve('../src/tms/client')];
  delete require.cache[require.resolve('../src/services/conversationEngine')];
  process.env.TMS_BASE_URL = url;
  process.env.TMS_TIMEOUT_MS = '1500';
  process.env.TMS_BACKOFF_BASE_MS = '5';
  process.env.TMS_MAX_RETRIES = '20';
  const eng = require('../src/services/conversationEngine');
  try {
    for (let i = 0; i < 4; i += 1) {
      const awb = `FLK${i}`;
      const ndr = flaky.addNdr({ awb });
      const r = await eng.startConversation(ndr, { apiKey: `flaky-${i}`, source: 'eval' });
      const id = String(r.conversation._id);
      await eng.handleCustomerMessage(id, `Deliver ${phrase} afternoon`);
      const reply = await eng.handleCustomerMessage(id, 'Yes, correct');
      assert.match(reply.messages[0].text, /re-attempt|confirm/i);
      const events = flaky.state.shipments.get(awb).timeline.filter((t) => t.event === 'REATTEMPT_SCHEDULED');
      assert.equal(events.length, 1, `AWB ${awb} must have exactly one re-attempt, got ${events.length}`);
    }
  } finally {
    server.closeAllConnections?.();
    server.close();
    process.env.TMS_BASE_URL = prevUrl;
    delete process.env.TMS_TIMEOUT_MS;
    delete process.env.TMS_BACKOFF_BASE_MS;
    delete process.env.TMS_MAX_RETRIES;
    delete require.cache[require.resolve('../src/tms/client')];
    delete require.cache[require.resolve('../src/services/conversationEngine')];
    engine = require('../src/services/conversationEngine');
  }
});

test('address: rejects a 5-digit pincode, accepts the correction, writes once after YES', async () => {
  const c = await begin({ reason: 'ADDRESS_ISSUE', lang: 'hinglish' });
  const r1 = await c.say('Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102');
  assert.match(r1, /41102/);
  assert.equal(c.ship().address.pincode, '400013', 'bad pincode must never reach the TMS');
  const r2 = await c.say('Sorry, 411021 hai');
  assert.match(r2, /Flat 302/);
  await c.say('Haan sahi hai');
  assert.deepEqual(
    { l: c.ship().address.line1, m: c.ship().address.landmark, p: c.ship().address.pincode },
    { l: 'Flat 302, Shanti Apartments, Sector 21', m: 'SBI ATM', p: '411021' },
  );
});

test('address: asks for what is missing, one thing at a time', async () => {
  const c = await begin({ reason: 'ADDRESS_ISSUE', lang: 'en' });
  const r1 = await c.say('The address is wrong');
  assert.match(r1, /pincode/i);
  const r2 = await c.say('Plot 9, Lane 4, Shivaji Colony');
  assert.match(r2, /landmark/i);
  const r3 = await c.say('Hanuman temple');
  assert.match(r3, /pincode/i);
  assert.doesNotMatch(r3, /landmark/i);
  const r4 = await c.say('600020');
  assert.match(r4, /confirm/i);
  await c.say('yes');
  assert.equal(c.ship().address.pincode, '600020');
});

test('address: unserviceable pincode is refused before any write', async () => {
  const c = await begin({ reason: 'ADDRESS_ISSUE', lang: 'en' });
  const r = await c.say('The address is wrong. It is Flat 5, MG Road, near SBI ATM, pincode 999999');
  assert.match(r, /cannot deliver/i);
  assert.equal(c.ship().address.pincode, '400013');
});

test('prepaid: switches only after YES and returns the payment link', async () => {
  const c = await begin({ reason: 'COD_NOT_READY', lang: 'en' });
  const r1 = await c.say('I did not have cash. Can I pay online instead?');
  assert.match(r1, /YES/);
  assert.equal(c.ship().payment_mode, 'COD');
  const r2 = await c.say('Yes, correct');
  assert.match(r2, /pay\.dellivery\.example/);
  assert.equal(c.ship().payment_mode, 'PREPAID_PENDING');
});

test('refusal: confirms once, then RTO', async () => {
  const c = await begin({ reason: 'CUSTOMER_REFUSED', lang: 'hinglish' });
  await c.say('Maine order hi nahi kiya. Cancel karo');
  assert.notEqual(c.ship().status, 'RTO_CONFIRMED');
  await c.say('Haan sahi hai');
  assert.equal(c.ship().status, 'RTO_CONFIRMED');
});

test('Hindi and Tamil customers get native-script replies', async () => {
  const hi = await begin({ lang: 'hi' });
  const r = await hi.say('हाँ चाहिए, कल दोपहर में आ जाइए।');
  assert.match(r, /[\u0900-\u097F]/);
  const ta = await begin({ lang: 'ta' });
  const r2 = await ta.say('ஆம் வேண்டும். நாளை மாலை வாருங்கள்.');
  assert.match(r2, /[\u0B80-\u0BFF]/);
});

test('STOP: opted out in the TMS, one confirmation, then silence, and no new conversation', async () => {
  const c = await begin({ lang: 'en' });
  const r = await c.say('STOP');
  assert.match(r, /unsubscribed|not message/i);
  assert.equal(c.ship().opted_out, true);
  assert.equal(await c.say('hello?'), '');
  assert.equal(await c.say('please deliver tomorrow'), '');
  const conv = await c.conv();
  assert.equal(conv.status, 'OPTED_OUT');
  assert.ok(await OptOut.exists({ awb: c.awb }));
  const again = await engine.startConversation(mock.state.ndrs.find((n) => n.awb === c.awb), { apiKey: `key-${keyCounter}` });
  assert.equal(again.blocked, 'OPTED_OUT');
});

test('abusive customer: closed politely, no TMS write, bot stays quiet', async () => {
  const c = await begin({ lang: 'en' });
  const before = mock.state.writeCalls;
  const r = await c.say('You people are useless idiots, stop wasting my time');
  assert.match(r, /support/i);
  assert.equal(mock.state.writeCalls, before);
  assert.equal((await c.conv()).status, 'CLOSED');
  assert.equal(await c.say('hello'), '');
});

test('discount and refund requests are never promised', async () => {
  const c = await begin({ reason: 'COD_NOT_READY', lang: 'en' });
  const r = await c.say('Give me 20% discount and I will accept it');
  assert.match(r, /not able to offer refunds, discounts/i);
  assert.doesNotMatch(r, /we will (give|offer)/i);
  assert.equal(c.ship().payment_mode, 'COD');
});

test('off-topic messages are steered back; three unclear messages hand off', async () => {
  const c = await begin({ lang: 'en' });
  const r = await c.say('What is the cricket score today?');
  assert.match(r, /only help with your delivery/i);
  await c.say('blah blah');
  await c.say('lorem ipsum');
  assert.equal((await c.conv()).status, 'HANDED_OFF');
});

test('reminder: exactly one, then escalated to ops', async () => {
  const c = await begin({ lang: 'en' });
  const stale = new Date(Date.now() - 31 * 60000);
  await Conversation.updateOne({ _id: c.id }, { $set: { lastAgentMessageAt: stale } });
  let r = await engine.runReminderScan();
  assert.equal(r.reminders, 1);
  r = await engine.runReminderScan();
  assert.equal(r.reminders, 0, 'only one reminder');
  assert.equal(await Message.countDocuments({ conversation: c.id, kind: 'REMINDER' }), 1);
  await Conversation.updateOne({ _id: c.id }, { $set: { reminderSentAt: new Date(Date.now() - 121 * 60000) } });
  r = await engine.runReminderScan();
  assert.equal(r.escalated, 1);
  const conv = await c.conv();
  assert.equal(conv.status, 'HANDED_OFF');
  assert.equal(conv.handoffReason, 'NO_REPLY');
});

test('eval conversations are never reminded or escalated', async () => {
  const c = await begin({ lang: 'en', source: 'eval' });
  await Conversation.updateOne({ _id: c.id }, { $set: { lastAgentMessageAt: new Date(Date.now() - 600 * 60000) } });
  const r = await engine.runReminderScan();
  assert.equal(await Message.countDocuments({ conversation: c.id, kind: 'REMINDER' }), 0);
  assert.ok(r);
});

test('human takeover silences the bot, human reply reaches the chat, release restores the bot', async () => {
  const c = await begin({ lang: 'en' });
  await engine.takeover(c.id, 'Ritu');
  assert.equal(await c.say('where is my parcel'), '');
  assert.equal((await c.conv()).unreadForOps, 1);
  await engine.humanReply(c.id, 'Hi, this is Ritu from Dellivery. Checking now.', 'Ritu');
  const human = await Message.findOne({ conversation: c.id, sender: 'HUMAN' });
  assert.match(human.text, /Ritu/);
  await engine.releaseToBot(c.id);
  assert.match(await c.say(`Deliver ${phrase} morning`), /confirm/i);
});

test('every step lands on the per-shipment timeline', async () => {
  const c = await begin({ lang: 'en' });
  await c.say(`Deliver ${phrase} morning`);
  await c.say('Yes');
  const types = (await TimelineEvent.find({ awb: c.awb }).sort({ at: 1 })).map((t) => t.type);
  for (const want of ['NDR_RECEIVED', 'CONVERSATION_STARTED', 'MESSAGE_IN', 'PROPOSAL', 'TMS_WRITE_OK', 'RESOLVED']) {
    assert.ok(types.includes(want), `timeline is missing ${want}: ${types.join(',')}`);
  }
});

test('LLM prompts contain no phone number, pincode, number or customer name', async () => {
  process.env.LLM_API_KEY = 'test-llm-key';
  const realFetch = global.fetch;
  const bodies = [];
  global.fetch = async (url, init) => {
    if (String(url).includes('groq')) {
      bodies.push(String(init.body));
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"intent":"UNKNOWN"}' } }], usage: { prompt_tokens: 50, completion_tokens: 3 } }) };
    }
    return realFetch(url, init);
  };
  try {
    const c = await begin({ lang: 'en', name: 'Ramesh Kumar' });
    await c.say('Ramesh Kumar here, my number is 9876543210, anyway hmm');
    assert.ok(bodies.length >= 1, 'classifier should have been called');
    const sent = bodies.join('\n');
    assert.doesNotMatch(sent, /9876543210|98765|Ramesh|Kumar/);
    assert.doesNotMatch(sent, /\d{3,}/);
  } finally {
    global.fetch = realFetch;
    delete process.env.LLM_API_KEY;
  }
});



test('voice call: speech goes through the same engine, is tagged as voice, and the link is not read aloud', async () => {
  const voice = require('../src/agent/voiceScript');
  const c = await begin({ reason: 'COD_NOT_READY', lang: 'en' });
  const r1 = await engine.handleCustomerMessage(c.id, 'I did not have cash. Can I pay online instead?', { channel: 'voice' });
  assert.match(r1.messages[0].text, /YES/, 'the call also reads back before writing');
  assert.equal(c.ship().payment_mode, 'COD');
  const r2 = await engine.handleCustomerMessage(c.id, 'Yes, correct', { channel: 'voice' });
  assert.equal(c.ship().payment_mode, 'PREPAID_PENDING');
  const spoken = voice.forVoice(r2.messages[0].text, 'English');
  assert.doesNotMatch(spoken, /https?:/);
  assert.match(spoken, /payment link to your chat/i);
  const tagged = await Message.find({ conversation: c.id, channel: 'voice' });
  assert.ok(tagged.length >= 4, 'customer and agent messages are tagged voice');
});

test('voice scripts exist in all four languages and use native script', () => {
  const voice = require('../src/agent/voiceScript');
  assert.match(voice.greeting('Hindi'), /[\u0900-\u097F]/);
  assert.match(voice.greeting('Tamil'), /[\u0B80-\u0BFF]/);
  assert.equal(voice.locale('Tamil'), 'ta-IN');
  assert.equal(voice.locale('Hindi'), 'hi-IN');
  assert.ok(voice.greeting('Hinglish').length > 20 && voice.greeting('English').length > 20);
});


