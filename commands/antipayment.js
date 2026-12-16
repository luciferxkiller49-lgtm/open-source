const store = require('../lib/store');
const { senderIsAdmin, botIsAdmin } = require('../lib/groupUtil');

function paymentNode(message) {
  let node = message;
  for (let i = 0; i < 8 && node; i++) {
    if (node.paymentMessage || node.paymentInviteMessage || node.requestPaymentMessage) return true;
    node = node.ephemeralMessage?.message ||
      node.viewOnceMessage?.message ||
      node.viewOnceMessageV2?.message ||
      node.viewOnceMessageV2Extension?.message ||
      node.documentWithCaptionMessage?.message;
  }
  return false;
}

async function guard(ctx) {
  const { sock, msg, from, isInstanceOwner } = ctx;
  if (!from.endsWith('@g.us')) {
    await sock.sendMessage(from, { text: '❌ This command only works in a group.' });
    return null;
  }
  let meta;
  try { meta = await sock.groupMetadata(from); }
  catch { await sock.sendMessage(from, { text: '❌ Could not read group info.' }); return null; }
  if (!isInstanceOwner && !senderIsAdmin(meta.participants, msg)) {
    await sock.sendMessage(from, { text: '❌ Only group admins can use this command.' });
    return null;
  }
  return { meta, botAdmin: botIsAdmin(meta.participants, sock) };
}

async function handlePayment(sock, msg, { dryRun = false } = {}) {
  const from = msg?.key?.remoteJid;
  if (!from?.endsWith('@g.us') || !paymentNode(msg.message)) return false;
  const settings = await store.getGroupSettings(from);
  if (!settings.antipayment) return false;

  console.log(`[ANTI-PAYMENT] detected group=${from} id=${msg.key?.id} dryRun=${dryRun}`);
  if (dryRun) return true;
  try {
    await sock.sendMessage(from, { delete: msg.key });
    console.log(`[ANTI-PAYMENT] deleted id=${msg.key?.id}`);
  } catch (e) {
    console.error(`[ANTI-PAYMENT] delete failed id=${msg.key?.id}:`, e.message);
  }
  return true;
}

module.exports = [
  {
    name: 'antipayment',
    aliases: ['antipay'],
    description: 'Block real WhatsApp payment-type messages in this group',
    category: 'group',
    async execute(ctx) {
      const g = await guard(ctx);
      if (!g) return;
      const { sock, from, args } = ctx;
      const opt = String(args[0] || 'status').toLowerCase();
      const current = !!(await store.getGroupSettings(from)).antipayment;
      if (!['on', 'off', 'status'].includes(opt)) {
        return sock.sendMessage(from, { text: 'Usage: .antipayment on | off | status' });
      }
      if (opt === 'status') {
        return sock.sendMessage(from, { text: `🛡️ Anti-payment is ${current ? 'ON' : 'OFF'}.` });
      }
      await store.setGroupSettings(from, { antipayment: opt === 'on' });
      return sock.sendMessage(from, {
        text: `🛡️ Anti-payment is now ${opt === 'on' ? 'ON' : 'OFF'}.${opt === 'on' && !g.botAdmin ? '\n⚠️ Bot ko admin banayein.' : ''}`
      });
    },
  },
  {
    name: 'testpayment',
    description: 'Owner-only local test of anti-payment detection (does not send a fake WhatsApp payment)',
    category: 'owner',
    async execute(ctx) {
      if (!ctx.isInstanceOwner) return;
      if (!ctx.from.endsWith('@g.us')) {
        return ctx.sock.sendMessage(ctx.from, { text: '❌ .testpayment test group mein chalayein.' });
      }
      const settings = await store.getGroupSettings(ctx.from);
      if (!settings.antipayment) {
        return ctx.sock.sendMessage(ctx.from, { text: '❌ Pehle .antipayment on karein.' });
      }
      const fake = {
        key: { remoteJid: ctx.from, id: `LOCAL-TEST-${Date.now()}` },
        message: { paymentMessage: { amount1000: 1, note: 'local test only' } }
      };
      const detected = await handlePayment(ctx.sock, fake, { dryRun: true });
      return ctx.sock.sendMessage(ctx.from, {
        text: detected
          ? '✅ Anti-payment detector passed. Real message send nahi kiya gaya.'
          : '❌ Anti-payment detector failed.'
      });
    },
  },
];

module.exports.handlePayment = handlePayment;
