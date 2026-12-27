// What the assistant says on an outbound call. Same four languages as the chat; Hindi and Tamil in
// native script. The call goes through the same dialog engine as the chat, so every safety rule
// (read-back before write, no promises, STOP) applies unchanged.

const GREETING = {
  English: 'Hello, this is Dellivery calling about your delivery. We sent you a message but did not hear back. How would you like to proceed?',
  Hinglish: 'Namaste, main Dellivery se bol raha hoon, aapki delivery ke baare mein. Humne aapko message bheja tha. Aap kya karna chahenge?',
  Hindi: 'नमस्ते, मैं Dellivery से बोल रहा हूँ, आपकी डिलीवरी के बारे में। हमने आपको संदेश भेजा था। आप क्या करना चाहेंगे?',
  Tamil: 'வணக்கம், நான் Dellivery-இலிருந்து உங்கள் டெலிவரி பற்றி அழைக்கிறேன். உங்களுக்குச் செய்தி அனுப்பினோம். என்ன செய்ய விரும்புகிறீர்கள்?',
};

const LINK_SENT = {
  English: 'I have sent the payment link to your chat.',
  Hinglish: 'Maine payment link aapki chat mein bhej diya hai.',
  Hindi: 'मैंने पेमेंट लिंक आपकी चैट में भेज दिया है।',
  Tamil: 'பேமெண்ட் லிங்கை உங்கள் சாட்டில் அனுப்பியுள்ளேன்.',
};

const GOODBYE = {
  English: 'Thank you. Goodbye.',
  Hinglish: 'Dhanyavaad. Namaste.',
  Hindi: 'धन्यवाद। नमस्ते।',
  Tamil: 'நன்றி. வணக்கம்.',
};

// Browser speech locales (Hinglish is Roman script, so an Indian-English voice reads it best)
const LOCALE = { English: 'en-IN', Hinglish: 'en-IN', Hindi: 'hi-IN', Tamil: 'ta-IN' };

const pick = (table, lang) => table[lang] || table.English;

/** A spoken reply must not read out a URL. Replace it with a pointer to the chat. */
function forVoice(text, lang) {
  if (!/https?:\/\//.test(text)) return text;
  const cleaned = text.replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  return `${cleaned} ${pick(LINK_SENT, lang)}`.trim();
}

module.exports = {
  greeting: (lang) => pick(GREETING, lang),
  goodbye: (lang) => pick(GOODBYE, lang),
  locale: (lang) => LOCALE[lang] || 'en-IN',
  forVoice,
};
