// Compatibility shim: the voice controller sends speech through the same engine as chat.
const { handleCustomerMessage } = require('./conversationEngine');

module.exports = { processEvalMessage: (id, text) => handleCustomerMessage(id, text) };
