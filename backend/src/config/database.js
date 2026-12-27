const mongoose = require('mongoose');
const log = require('../lib/log');

// Retries instead of exiting, so a briefly unreachable Atlas does not crash a freshly woken dyno.
async function connectDB(retries = 5) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
      log.info('MongoDB connected');
      return;
    } catch (err) {
      log.error(`MongoDB connection failed (attempt ${attempt}/${retries}): ${err.message}`);
      if (attempt >= retries) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

module.exports = connectDB;
