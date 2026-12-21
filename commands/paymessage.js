// commands/paymessage.js
// Payment message bhejne ka command — target group ya current chat mein
// Syntax:
//   .paymessage <caption>                          → isi chat mein
//   .paymessage <group link> <caption>             → us group mein
//   .paymessage status <group link> <caption>      → us group ke group status mein
const crypto = require('crypto');

const GROUP_LINK_RE = /chat\.whatsapp\.com\/([0-9A-Za-z]{18,24})/i;

function extractGroupCode(text) {
  const m = GROUP_LINK_RE.exec(text);
  return m ? m[1] : null;
}

module.exports = {
  name: 'paymessage',
  category: 'general',
  aliases: ['paymsg', 'sendpay'],

  execute: async (ctx) => {
    const { sock, rawSock, from, msg, text, reply, react, isInstanceOwner, args } = ctx;

    // Sirf bot number (instance owner) chala sake
    if (!isInstanceOwner) {
      return reply('❌ Ye command sirf bot ke owner (bot number) chala sakta hai.');
    }

    if (!text || !text.trim()) {
      return reply('❌ Usage:\n.paymessage <caption>\n.paymessage <group link> <caption>\n.paymessage status <group link> <caption>');
    }

    let targetChat = from;
    let caption = text.trim();
    let isStatus = false;

    // Check karo ke pehla word "status" hai ya nahi
    const parts = text.trim().split(/\s+/);
    if (parts[0].toLowerCase() === 'status') {
      isStatus = true;
      parts.shift();
    }

    // Check karo ke pehla word group link hai ya nahi
    const firstWord = parts[0] || '';
    const code = extractGroupCode(firstWord);
    if (code) {
      // Group link hai — us group ko resolve karo
      try {
        const info = await sock.groupGetInviteInfo(code);
        if (!info?.id) {
          return reply('❌ Group nahi mila (link expire ya galat).');
        }
        targetChat = info.id;
        parts.shift(); // link hata do
        caption = parts.join(' ').trim();
      } catch (e) {
        return reply(`❌ Group link se group nahi mila: ${String(e?.message || e).slice(0, 100)}`);
      }
    }

    if (!caption) {
      return reply('❌ Caption khali hai. Link ke baad caption likho.');
    }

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

      if (isStatus) {
        // Group status mein payment message bhejna
        // Note: WhatsApp group status ke liye payment message support karta hai ya nahi — ye test karna padega
        console.log(`[PAYMESSAGE] Sending STATUS payment to ${targetChat} | caption=${caption}`);
        await targetSock.relayMessage(targetChat, payload, { messageId: newMsgId, additionalNodes: [] });
        // Group status ke liye alag wrapper ho sakta hai
        // Agar ye kaam na kare to batana, main groupStatus wrapper try karunga
      } else {
        console.log(`[PAYMESSAGE] Sending to ${targetChat} | caption=${caption}`);
        await targetSock.relayMessage(targetChat, payload, { messageId: newMsgId });
      }

      if (typeof react === 'function') await react('✅');
      console.log(`[PAYMESSAGE] Success id=${newMsgId} target=${targetChat}`);

      // Agar target current chat nahi tha, to confirm reply bhejo
      if (targetChat !== from) {
        await reply(`✅ Payment message bhej diya ${targetChat.split('@')[0]} mein (caption: "${caption.slice(0, 50)}")`);
      }
    } catch (e) {
      console.error('[PAYMESSAGE] Fail:', e);
      await reply(`❌ Error: ${String(e?.message || e).slice(0, 150)}`);
    }
  },
};
