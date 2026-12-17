// lib/antipaylink.js
// Payment message (requestPaymentMessage / sendPaymentMessage) jis ke caption/note mein
// group ya channel link ho — usay detect kar ke warn/kick karta hai.
// Modes: false (off) | 'warn' | 'kick'
// NOTE: delete mode nahi hai kyunke payment message WhatsApp deleteForEveryone support nahi karta.
const store = require('./store');
const { removeAndNotify, targetOf } = require('./removeNotice');
const deleteGuard = require('./deleteGuard');
const { warn, userOf } = require('./warnNotice');

const MAX_WARNINGS = 3;
const warnings = new Map();

function extractPaymentText(msg) {
  const m = msg?.message || {};
  const rp = m.requestPaymentMessage;
  const sp = m.sendPaymentMessage;
  if (rp) {
    return (
      rp.noteMessage?.extendedTextMessage?.text ||
      rp.noteMessage?.conversation ||
      rp.caption ||
      ''
    );
  }
  if (sp) {
    return (
      sp.noteMessage?.extendedTextMessage?.text ||
      sp.noteMessage?.conversation ||
      sp.caption ||
      ''
    );
  }
  return '';
}

function isPaymentMessage(msg) {
  const m = msg?.message || {};
  return !!(m.requestPaymentMessage || m.sendPaymentMessage);
}

const LINK_RE = /(?:chat\.whatsapp\.com\/|whatsapp\.com\/channel\/)/i;

async function handleAntipaylink(sock, msg, from, sender, isGroup, isBotAdmin, isSenderAdmin) {
  if (!isGroup || isSenderAdmin) return false;
  if (msg.key?.fromMe) return false;

  const groupSettings = await store.getGroupSettings(from);
  const mode = groupSettings.antipaylink;
  if (!mode || mode === 'off') return false;

  if (!isPaymentMessage(msg)) return false;

  const text = extractPaymentText(msg);
  if (!text || !LINK_RE.test(text)) return false;

  if (!isBotAdmin) return false;
  if (deleteGuard.has(msg.key.id)) return true;

  console.log(`[ANTIPAYLINK] payment+link from ${sender} in ${from}: mode ${mode}`);

  // Kick mode: member ko nikalo
  if (mode === 'kick') {
    await removeAndNotify(sock, from, targetOf(msg, sender), 'payment message ke saath group/channel link bhejna mana hai').catch(() => {});
    deleteGuard.mark(msg.key.id);
    return true;
  }

  // Warn mode
  if (mode === 'warn') {
    const userKey = `${userOf(sock.user?.id)}:${from}:${sender}`;
    const count = (warnings.get(userKey) || 0) + 1;
    if (count >= MAX_WARNINGS) {
      warnings.delete(userKey);
      await removeAndNotify(sock, from, targetOf(msg, sender), 'baar baar payment message ke saath link bhejna mana hai (3 warnings)').catch(() => {});
    } else {
      warnings.set(userKey, count);
      await warn(sock, from, sender, `payment message ke saath group/channel link bhejna mana hai! (${count}/${MAX_WARNINGS})`);
    }
    deleteGuard.mark(msg.key.id);
    return true;
  }

  return false;
}

module.exports = { handleAntipaylink, isPaymentMessage, extractPaymentText };
