const { getTmsClient } = require('../tms/client');
const { startConversation, handleCustomerMessage } = require('../services/conversationEngine');
const log = require('../lib/log');

// Test hooks used by the automated evaluation. Enabled with ENABLE_EVAL_ENDPOINTS (see app.js).

function fail(res, err, fallback) {
  const status = err.statusCode || (err.status && err.status < 500 ? err.status : null) || (err.name === 'TmsError' ? 502 : 500);
  log.error(`${fallback}: ${err.code || err.message}`);
  return res.status(status).json({ success: false, message: status === 500 ? fallback : err.message });
}

async function startEvaluationConversation(req, res) {
  try {
    const { awb, tms_api_key: apiKey } = req.body || {};
    if (typeof awb !== 'string' || !awb.trim() || typeof apiKey !== 'string' || !apiKey.trim()) {
      return res.status(400).json({ success: false, message: 'awb and tms_api_key are required' });
    }
    const ndr = await getTmsClient().getNdrByAwb(awb.trim(), { apiKey: apiKey.trim() });
    if (!ndr) return res.status(404).json({ success: false, message: 'No NDR found for this AWB' });

    const result = await startConversation(ndr, { apiKey: apiKey.trim(), source: 'eval' });
    if (result.blocked) return res.status(409).json({ success: false, message: 'Customer has opted out' });
    return res.status(200).json({
      conversation_id: String(result.conversation._id),
      messages: result.messages.map((m) => ({ text: m.text })),
    });
  } catch (err) {
    return fail(res, err, 'Could not start conversation');
  }
}

async function sendEvaluationMessage(req, res) {
  try {
    const result = await handleCustomerMessage(req.params.id, req.body?.text);
    return res.status(200).json({ conversation_id: result.conversation_id, status: result.status, messages: result.messages });
  } catch (err) {
    return fail(res, err, 'Could not process message');
  }
}

module.exports = { startEvaluationConversation, sendEvaluationMessage };
