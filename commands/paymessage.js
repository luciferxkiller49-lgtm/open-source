// commands/paymessage.js
//
// TEST COMMAND: WhatsApp payment message (requestPaymentMessage) bhejta hai
// caption ke saath — taake anti-payment-link command test ho sake.
//
// Syntax: .paymessage <caption text>
// Example: .paymessage https://chat.whatsapp.com/XXXXX
//
// NOTE: Sab users chala sakte hain (owner-only nahi) — test ke liye.

module.exports = {
  name: 'paymessage',
  category: 'general',
  aliases: ['paymsg', 'sendpay'],
  execute: async (ctx) => {
    const { sock, from, msg, text, reply } = ctx;

    if (!text || !text.trim()) {
      return reply('❌ Usage: .paymessage <caption text>\nExample: .paymessage https://chat.whatsapp.com/XXXXX');
    }

    const caption = text.trim();
    const senderJid = msg.key.participant || msg.key.remoteJid || from;
    const nowSec = Math.floor(Date.now() / 1000);

    // Default amount: 1 PKR (amount1000 = 1000). Compulsory field hai.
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
        expiryTimestamp: nowSec + 86400, // 24 ghante
        amount: {
          value: 1,
          offset: 1000,
          currency: 'PKR',
        },
        background: {
          id: 'DEFAULT',
          placeholderArgb: 0xff000000,
          textArgb: 0xffffffff,
          subtextArgb: 0xffffffff,
        },
      },
    };

    try {
      await sock.relayMessage(from, payload, { messageId: msg.key.id });
      await ctx.react('✅');
    } catch (e) {
      // Fallback: agar relayMessage fail ho to sendMessage try karo (kuch Baileys versions mein)
      try {
        await sock.sendMessage(from, payload);
        await ctx.react('✅');
      } catch (e2) {
        await reply(`❌ Payment message bhejne mein fail: ${String(e2?.message || e2).slice(0, 120)}`);
      }
    }
  },
};
