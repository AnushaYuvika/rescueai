require('dotenv').config({ quiet: true });
const { getTmsClient } = require('../src/tms/client');

(async () => {
  try {
    const base = process.env.PUBLIC_WEBHOOK_URL;
    if (!base || !base.startsWith('https://')) throw new Error('Set PUBLIC_WEBHOOK_URL to the public HTTPS URL of /api/webhooks/tms');
    const url = process.env.WEBHOOK_SECRET ? `${base}?secret=${encodeURIComponent(process.env.WEBHOOK_SECRET)}` : base;
    const result = await getTmsClient().registerWebhook(url);
    console.log('Webhook registered:', result);
  } catch (err) {
    console.error('Webhook registration failed:', err.message);
    process.exitCode = 1;
  }
})();
