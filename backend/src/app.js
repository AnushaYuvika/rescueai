const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { requireOpsKey, demoLogin } = require('./middleware/ops.Auth');
const ops = require('./controllers/ops.controller');
const evalCtl = require('./controllers/eval.controller');
const chat = require('./controllers/chat.controller');
const voiceRoutes = require('./routes/voice.routes');
const { handleWebhook } = require('./services/ndrSync');
const log = require('./lib/log');

const app = express();
app.set('trust proxy', 1);

const extraOrigins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(
  cors({
    origin: (origin, cb) => {
      if (
        !origin ||
        /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
        /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin) ||
        extraOrigins.includes(origin)
      ) return cb(null, true);
      return cb(null, false);
    },
    allowedHeaders: ['Content-Type', 'Authorization', 'x-ops-api-key', 'x-demo-token'],
  }),
);
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false })); // Twilio voice callbacks are form-encoded

// Public health check. The frontend polls it to show "server is waking up" on a sleeping Render dyno.
app.get('/api/health', (req, res) =>
  res.json({ success: true, message: 'Dellivery RescueAI API is healthy', db: mongoose.connection.readyState === 1 ? 'up' : 'down', uptimeSeconds: Math.round(process.uptime()) }),
);

// Demo login for judges and trials: a signed, expiring, rate-limited session (no ops key needed)
app.post('/api/auth/demo', demoLogin);

// Customer channel (WhatsApp-style web chat, token in the link)
app.get('/api/chat/:id', chat.getChat);
app.get('/api/chat/:id/messages', chat.getChat);
app.post('/api/chat/:id/messages', chat.postChatMessage);

// Automated evaluation hooks
if (process.env.ENABLE_EVAL_ENDPOINTS !== 'false') {
  app.post('/api/eval/conversations', evalCtl.startEvaluationConversation);
  app.post('/api/eval/conversations/:id/messages', evalCtl.sendEvaluationMessage);
}

// TMS webhook (it drops events, so polling stays on). Optional shared secret in the URL.
app.post('/api/webhooks/tms', async (req, res) => {
  if (process.env.WEBHOOK_SECRET && req.query.secret !== process.env.WEBHOOK_SECRET) return res.status(401).json({ success: false });
  const event = req.body?.event || req.body?.type;
  const awb = req.body?.data?.awb || req.body?.awb;
  if (event !== 'ndr.created') return res.json({ success: true, message: 'Event ignored' });
  if (!awb) return res.status(400).json({ success: false, message: 'awb missing' });
  try {
    await handleWebhook(awb);
    res.json({ success: true });
  } catch (err) {
    log.error(`Webhook failed: ${err.code || err.message}`);
    res.status(500).json({ success: false });
  }
});

app.use('/api/voice', voiceRoutes);

// Ops console API (all behind the ops key)
const r = express.Router();
r.use(requireOpsKey);
r.get('/ping', ops.ping);
r.get('/metrics', ops.metrics);
r.get('/conversations', ops.listConversations);
r.get('/conversations/:id', ops.getConversation);
r.get('/conversations/:id/messages', ops.getConversation); // kept for older clients
r.post('/conversations/:id/takeover', ops.takeover);
r.post('/conversations/:id/handoff', ops.takeover); // alias
r.post('/conversations/:id/reply', ops.reply);
r.post('/conversations/:id/release', ops.release);
r.post('/conversations/:id/resolve', ops.resolve);
r.post('/conversations/:id/remind', ops.remindNow);
r.post('/conversations/:id/escalate', ops.escalateNow);
r.post('/conversations/:id/voice/start', ops.voiceStart);
r.post('/conversations/:id/voice/turn', ops.voiceTurn);
r.post('/conversations/:id/voice/end', ops.voiceEnd);
r.get('/shipments/:awb/timeline', ops.getShipmentTimeline);
r.get('/ndrs', ops.listNdrs);
r.post('/ndrs/sync', ops.syncFeed);
r.post('/ndrs/:id/contact', ops.contact);
r.post('/demo/start', ops.demoStart);
r.get('/brands', ops.listBrands);
r.put('/brands/:brand', ops.updateBrand);
r.get('/eval-report', ops.evalReport);
r.get('/writes', ops.writes);
app.use('/api/ops', r);

app.use((req, res) => res.status(404).json({ success: false, message: 'Route not found' }));
app.use((err, req, res, next) => {
  log.error(`Unhandled API error: ${err.message}`);
  res.status(err.status || 500).json({ success: false, message: err.status ? err.message : 'Internal server error' });
});

module.exports = app;


