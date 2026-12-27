const Conversation = require('../models/conversation.model');
const { syncNdrs, autoContact } = require('./ndrSync');
const { runReminderScan } = require('./conversationEngine');
const { initiateVoiceCall } = require('./voiceCall.service');
const log = require('../lib/log');

const timers = [];
let polling = false;
let scanning = false;

async function pollNdrs() {
  if (polling || !process.env.TMS_API_KEY) return;
  polling = true;
  try {
    const r = await syncNdrs();
    const started = process.env.AUTO_CONTACT === 'true' ? await autoContact() : 0;
    log.info(`NDR poll: ${r.fetched} fetched, ${r.inserted} new, ${started} contacted`);
  } catch (err) {
    log.error(`NDR poll failed: ${err.code || err.message}`);
  } finally {
    polling = false;
  }
}

// Outbound voice call (bonus): one call for customers who ignored the chat reminder.
async function voiceScan() {
  if (process.env.VOICE_CALL_ENABLED !== 'true') return 0;
  const delay = (Number(process.env.VOICE_CALL_DELAY_MINUTES) || 10) * 60000;
  const due = await Conversation.find({
    status: 'ACTIVE', optedOut: false, source: { $ne: 'eval' },
    reminderSentAt: { $ne: null, $lte: new Date(Date.now() - delay) },
    voiceCallAttemptedAt: null, phoneEnc: { $ne: null },
  }).limit(10);
  let started = 0;
  for (const c of due) {
    const claimed = await Conversation.findOneAndUpdate({ _id: c._id, voiceCallAttemptedAt: null }, { $set: { voiceCallAttemptedAt: new Date(), voiceCallStatus: 'queued' } });
    if (!claimed) continue;
    try {
      const r = await initiateVoiceCall(claimed);
      await Conversation.updateOne({ _id: c._id }, { $set: { voiceCallSid: r.callSid || null, voiceCallStatus: r.skipped ? 'canceled' : r.status || 'queued', voiceCallUpdatedAt: new Date() } });
      if (!r.skipped) started += 1;
    } catch (err) {
      await Conversation.updateOne({ _id: c._id }, { $set: { voiceCallStatus: 'failed', voiceCallUpdatedAt: new Date() } });
      log.error(`Voice call failed: ${err.message}`);
    }
  }
  return started;
}

async function scan() {
  if (scanning) return;
  scanning = true;
  try {
    const r = await runReminderScan();
    const calls = await voiceScan();
    if (r.reminders || r.escalated || calls) log.info(`Scan: ${r.reminders} reminders, ${r.escalated} escalated, ${calls} calls`);
  } catch (err) {
    log.error(`Reminder scan failed: ${err.message}`);
  } finally {
    scanning = false;
  }
}

function start() {
  if (timers.length) return;
  if (process.env.ENABLE_NDR_POLLING !== 'false') {
    setTimeout(pollNdrs, 3000).unref?.();
    timers.push(setInterval(pollNdrs, Number(process.env.NDR_POLL_INTERVAL_MS) || 10 * 60 * 1000));
  }
  if (process.env.ENABLE_REMINDERS !== 'false') {
    timers.push(setInterval(scan, Number(process.env.REMINDER_SCAN_MS) || 60 * 1000));
  }
  timers.forEach((t) => t.unref?.());
}

function stop() {
  timers.splice(0).forEach(clearInterval);
}

module.exports = { start, stop, pollNdrs, scan };
