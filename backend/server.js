require('dotenv').config({ quiet: true });
const app = require('./src/app');
const connectDB = require('./src/config/database');
const scheduler = require('./src/services/scheduler');
const { BrandConfig } = require('./src/models/support.models');
const { setOverrides } = require('./src/agent/brands');
const log = require('./src/lib/log');

const PORT = Number(process.env.PORT) || 5000;
let server;

async function loadBrandOverrides() {
  const rows = await BrandConfig.find({}).lean();
  setOverrides(new Map(rows.map((r) => [r.brand, { tone: r.tone, allowedActions: r.allowedActions, languages: r.languages, reminderAfterMinutes: r.reminderAfterMinutes }])));
}

async function startServer() {
  // Listen first so Render sees an open port and /api/health can answer while Mongo connects.
  server = app.listen(PORT, () => log.info(`Dellivery RescueAI backend listening on port ${PORT}`));
  await connectDB();
  await loadBrandOverrides();
  scheduler.start();
}

function shutdown(signal) {
  log.info(`${signal} received. Shutting down...`);
  scheduler.stop();
  setTimeout(() => process.exit(1), 10000).unref();
  if (server) server.close(() => process.exit(0));
  else process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer().catch((err) => {
  log.error(`Server startup failed: ${err.message}`);
  process.exit(1);
});
