// commands/paymessage.js
const crypto = require('crypto');

module.exports = {
  name: 'paymessage',
  category: 'general',
  aliases: ['paymsg', 'sendpay'],

  execute: async (ctx) => {
    const { sock, rawSock, from, msg, text, reply, react, isInstanceOwner } = ctx;

    // Sirf bot ke apne number (instance owner) ko allow
    if (!isInstanceOwner) {
      return reply('❌ Ye command sirf bot ke owner (bot number) chala sakta hai.');
    }

    if (!text || !text.trim()) {
      return reply('❌ Usage: .paymessage <caption text>\nExample: .paymessage hello');
    }

    const caption = text.trim();
    const senderJid = msg.key.participant || msg.key.remoteJid || from;
    const nowSec = Math.floor(Date.now() / 1000);
    const newMsgId = '3EB0' + crypto.randomBytes(8).toString('hex').toUpperCase();

    const payload = {
      requestPaymentMessage: {
        currencyCodeIso4217: 'PKR',
        amount1000: 1000,
        requestFrom: senderJid,
        noteMessage: {
          extendedTextMessage: {
            text: caption,
          },
        },
        expiryTimestamp: nowSec + 86400,
        amount: {
          value: 1,
          offset: 1000,
          currency: 'PKR',
        },
      },
    };

    try {
      const targetSock = rawSock || sock;
      if (typeof targetSock.relayMessage !== 'function') {
        console.error('[PAYMESSAGE] relayMessage available nahi hai');
        return reply('❌ Socket mein relayMessage nahi hai.');
      }

      console.log(`[PAYMESSAGE] Sending to ${from} | caption=${caption}`);
      await targetSock.relayMessage(from, payload, { messageId: newMsgId });
      if (typeof react === 'function') await react('✅');
      console.log(`[PAYMESSAGE] Success id=${newMsgId}`);
    } catch (e) {
      console.error('[PAYMESSAGE] Fail:', e);
      await reply(`❌ Error: ${String(e?.message || e).slice(0, 150)}`);
    }
  },
};
