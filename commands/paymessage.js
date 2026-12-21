// commands/paymessage.js
const crypto = require('crypto');
const bulkCache = require('../lib/bulkCache');

const GROUP_LINK_RE = /chat\.whatsapp\.com\/([0-9A-Za-z]{18,24})/i;

function extractGroupCode(text) {
  const m = GROUP_LINK_RE.exec(text);
  return m ? m[1] : null;
}

function buildPaymentPayload(caption, senderJid) {
  const nowSec = Math.floor(Date.now() / 1000);
  return {
    requestPaymentMessage: {
      currencyCodeIso4217: 'PKR',
      amount1000: 1000,
      requestFrom: senderJid,
      noteMessage: {
        extendedTextMessage: { text: caption },
      },
      expiryTimestamp: nowSec + 86400,
      amount: { value: 1, offset: 1000, currency: 'PKR' },
    },
  };
}

module.exports = {
  name: 'paymessage',
  category: 'general',
  aliases: ['paymsg', 'sendpay'],

  execute: async (ctx) => {
    const { sock, rawSock, from, msg, text, reply, react, isInstanceOwner } = ctx;

    if (!isInstanceOwner) {
      return reply('❌ Ye command sirf bot ke owner (bot number) chala sakta hai.');
    }

    if (!text || !text.trim()) {
      return reply('❌ Usage:\n.paymessage <caption>\n.paymessage <group link> <caption>\n.paymessage all <caption>');
    }

    const parts = text.trim().split(/\s+/);
    const firstWord = parts[0] || '';
    const senderJid = msg.key.participant || msg.key.remoteJid || from;
    const targetSock = rawSock || sock;

    if (typeof targetSock.relayMessage !== 'function') {
      return reply('❌ Socket mein relayMessage nahi hai.');
    }

    // ---- ALL: sab groups mein bhejo ----
    if (firstWord.toLowerCase() === 'all') {
      const caption = parts.slice(1).join(' ').trim();
      if (!caption) return reply('❌ Caption khali hai. .paymessage all <caption>');

      let groupIds = [];
      try {
        if (typeof bulkCache.allChatIds === 'function') {
          groupIds = (await bulkCache.allChatIds()).filter((j) => j.endsWith('@g.us'));
        }
      } catch (e) {
        console.error('[PAYMESSAGE] allChatIds fail:', e.message);
      }

      if (!groupIds.length) {
        return reply('❌ Koi group nahi mila jahan bot member ho.');
      }

      let ok = 0; let fail = 0;
      for (const gid of groupIds) {
        try {
          const payload = buildPaymentPayload(caption, senderJid);
          const newMsgId = '3EB0' + crypto.randomBytes(8).toString('hex').toUpperCase();
          await targetSock.relayMessage(gid, payload, { messageId: newMsgId });
          ok++;
          await new Promise((r) => setTimeout(r, 500)); // rate limit se bachne ke liye
        } catch (e) {
          fail++;
          console.error(`[PAYMESSAGE] all fail ${gid}:`, e.message);
        }
      }

      await react('✅');
      return reply(`✅ ${ok}/${groupIds.length} groups mein payment message bheja. ${fail} fail.`);
    }

    // ---- Group link ya current chat ----
    let targetChat = from;
    let caption = text.trim();

    const code = extractGroupCode(firstWord);
    if (code) {
      try {
        const info = await sock.groupGetInviteInfo(code);
        if (!info?.id) return reply('❌ Group nahi mila.');
        targetChat = info.id;
        caption = parts.slice(1).join(' ').trim();
      } catch (e) {
        return reply(`❌ Group link se group nahi mila: ${String(e?.message || e).slice(0, 100)}`);
      }
    }

    if (!caption) return reply('❌ Caption khali hai.');

    try {
      const payload = buildPaymentPayload(caption, senderJid);
      const newMsgId = '3EB0' + crypto.randomBytes(8).toString('hex').toUpperCase();
      await targetSock.relayMessage(targetChat, payload, { messageId: newMsgId });
      await react('✅');
      console.log(`[PAYMESSAGE] Success target=${targetChat}`);
      if (targetChat !== from) {
        await reply(`✅ Payment message bhej diya ${targetChat.split('@')[0]} mein.`);
      }
    } catch (e) {
      await reply(`❌ Error: ${String(e?.message || e).slice(0, 150)}`);
    }
  },
};
