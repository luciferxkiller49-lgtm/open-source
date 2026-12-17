// commands/paymessage.js
const crypto = require('crypto');

module.exports = {
  name: 'paymessage',
  category: 'general',
  aliases: ['paymsg', 'sendpay'],
  execute: async (ctx) => {
    const { sock, rawSock, from, msg, text, reply, react } = ctx;

    if (!text || !text.trim()) {
      return reply('❌ Usage: .paymessage <caption text>\nExample: .paymessage hello');
    }

    const caption = text.trim();
    // Sender JID (Group mein participant, DM mein remoteJid)
    const senderJid = msg.key.participant || msg.key.remoteJid || from;
    const nowSec = Math.floor(Date.now() / 1000);

    // Baileys relayMessage ke liye unique messageId (agar msg.key.id masla kare to)
    const newMsgId = '3EB0' + crypto.randomBytes(8).toString('hex').toUpperCase();

    // WhatsApp Payment Request Payload
    const payload = {
      requestPaymentMessage: {
        currencyCodeIso4217: 'PKR', // Pakistan ka currency
        amount1000: 1000,            // Default 1 PKR (amount * 1000)
        requestFrom: senderJid,
        noteMessage: {
          extendedTextMessage: {
            text: caption,           // Yahan aap ka caption/link aayega
          },
        },
        expiryTimestamp: nowSec + 86400, // 24 hours
        amount: {
          value: 1,
          offset: 1000,
          currency: 'PKR',
        },
      },
    };

    try {
      // Pehle check karo rawSock hai ya nahi
      const targetSock = rawSock || sock;
      if (typeof targetSock.relayMessage !== 'function') {
        console.error('[PAYMESSAGE] relayMessage function available nahi hai!');
        return reply('❌ Bot socket mein relayMessage nahi hai (signedSock issue).');
      }

      console.log(`[PAYMESSAGE] Sending payment message to ${from} with caption: ${caption}`);
      
      // relayMessage call
      await targetSock.relayMessage(from, payload, { messageId: newMsgId });
      
      // Success react
      if (typeof react === 'function') await react('✅');
      console.log(`[PAYMESSAGE] Success! id=${newMsgId}`);

    } catch (e) {
      console.error('[PAYMESSAGE] Fail:', e);
      await reply(`❌ Payment message bhejne mein error: ${String(e?.message || e).slice(0, 150)}`);
    }
  },
};
