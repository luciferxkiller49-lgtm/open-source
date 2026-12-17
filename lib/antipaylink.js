// lib/antipaylink.js
// Payment message (requestPaymentMessage / sendPaymentMessage) jis ke caption/note mein
// group ya channel link ho — usay detect kar ke delete/kick/warn karta hai.
// Modes: false (off) | 'delete' | 'warn' | 'kick'
const store = require('./store');
const { removeAndNotify, targetOf } = require('./removeNotice');
const deleteGuard = require('./deleteGuard');
const { warn, userOf } = require('./warnNotice');
const { safeDelete } = require('./deleteQueue');

const MAX_WARNINGS = 3;
const warnings = new Map();

// Payment message ke andar se caption/link text nikalna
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
  if (!isGroup || isSenderAdmin) return false;   // admin ka message chhodo
  if (msg.key?.fromMe) return false;             // bot ka apna message chhodo

  const groupSettings = await store.getGroupSettings(from);
  const mode = groupSettings.antipaylink;
  if (!mode || mode === 'off') return false;

  if (!isPaymentMessage(msg)) return false;

  const text = extractPaymentText(msg);
  if (!text || !LINK_RE.test(text)) return false;

  if (!isBotAdmin) return false;
  if (deleteGuard.has(msg.key.id)) return true;  // doosre bot ne pehle hi handle kar liya

  console.log(`[ANTIPAYLINK] payment+link from ${sender} in ${from}: mode ${mode}`);

  // Kick mode: pehle member ko nikalo
  if (mode === 'kick') {
    await removeAndNotify(sock, from, targetOf(msg, sender), 'payment message ke saath group/channel link bhejna mana hai').catch(() => {});
  }

  // Delete: per-group qatar + retry
  const res = await safeDelete(
    sock,
    from,
    { remoteJid: from, fromMe: false, id: msg.key.id, participant: msg.key.participant || msg.key.participantAlt },
    { skipIfGuarded: true }
  );
  if (res.ok) deleteGuard.mark(msg.key.id);
  else console.error(`[ANTIPAYLINK] delete fail ${msg.key.id}: ${res.error} (${res.attempts} koshish)`);

  if (mode === 'kick') return true;
  if (!res.ok) return false;

  if (mode === 'warn') {
    const userKey = `${userOf(sock.user?.id)}:${from}:${sender}`;
    const count = (warnings.get(userKey) || 0) + 1;
    if (count >= MAX_WARNINGS) {
      warnings.delete(userKey);
      await removeAndNotify(sock, from, targetOf(msg, sender), 'baar baar payment message ke saath link bhejna mana hai (3 warnings)');
    } else {
      warnings.set(userKey, count);
      await warn(sock, from, sender, `payment message ke saath group/channel link bhejna mana hai! (${count}/${MAX_WARNINGS})`);
    }
  } else {
    await warn(sock, from, sender, 'payment message ke saath group/channel link bhejna mana hai!');
  }
  return true;
}

module.exports = { handleAntipaylink, isPaymentMessage, extractPaymentText };
