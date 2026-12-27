const mongoose = require('mongoose');

// A TMS write we have started. The Idempotency-Key is stored with it, so a retry after a crash or a
// lost response replays the same key and the TMS cannot book it twice.
const writeLogSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    awb: String,
    tenant: String,
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation' },
    kind: String,
    payload: mongoose.Schema.Types.Mixed,
    status: { type: String, enum: ['PENDING', 'SUCCESS', 'FAILED'], default: 'PENDING' },
    response: mongoose.Schema.Types.Mixed,
    attempts: { type: Number, default: 0 },
    reconciled: { type: Boolean, default: false },
    error: String,
  },
  { timestamps: true },
);

const optOutSchema = new mongoose.Schema(
  {
    tenant: String,
    awb: String,
    phoneHash: { type: String, index: true },
  },
  { timestamps: true },
);
optOutSchema.index({ tenant: 1, awb: 1 });

const brandConfigSchema = new mongoose.Schema(
  {
    brand: { type: String, required: true, unique: true },
    tone: String,
    allowedActions: [String],
    languages: [String],
    reminderAfterMinutes: { type: Number, default: null },
  },
  { timestamps: true },
);

// NDR feed synced from the TMS (default tenant) for the ops console.
const ndrSchema = new mongoose.Schema(
  {
    tenant: { type: String, index: true },
    ndrId: { type: String, required: true },
    awb: { type: String, required: true, index: true },
    brand: String,
    reasonCode: { type: String, index: true },
    courierRemark: String,
    attemptNo: Number,
    attemptedAt: Date,
    paymentMode: String,
    codAmount: Number,
    customerName: String,
    phoneEnc: String,
    phoneLast4: String,
    phoneHash: String,
    preferredLanguage: String,
    city: String,
    status: { type: String, default: 'open' },
    conversation: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', default: null },
    lastSyncedAt: Date,
  },
  { timestamps: true },
);
ndrSchema.index({ tenant: 1, ndrId: 1 }, { unique: true });
ndrSchema.index({ attemptedAt: -1 });

module.exports = {
  WriteLog: mongoose.model('WriteLog', writeLogSchema),
  OptOut: mongoose.model('OptOut', optOutSchema),
  BrandConfig: mongoose.model('BrandConfig', brandConfigSchema),
  // Own collection name: the pre-rewrite app left an 'ndrs' collection with a unique index on ndrId alone.
  Ndr: mongoose.model('Ndr', ndrSchema, 'ndr_feed'),
};

