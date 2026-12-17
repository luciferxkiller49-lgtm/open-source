const {
  default: makeWASocket,
  DisconnectReason,
  Browsers
} = require('@whiskeysockets/baileys');
const { unwrapMessage, extractText } = require('./lib/messageText');
const { getWaVersion, invalidateWaVersion } = require('./lib/waVersion');
const { Boom } = require('@hapi/boom');
const { signedSock } = require('./lib/signature');
const { buildConnectMessage } = require('./lib/connectMessage');
const config = require('./config');
const logger = require('./lib/quietLogs');
const { useMongoDBAuthState, getAppSessions, purgeUnlinkedSessions } = require('./lib/mongoAuth');
const sessionFix = require('./lib/sessionFix');
const viewOnceCache = require('./lib/viewOnceCache');
const pollPanel = require('./lib/pollPanel');
const groupStatus = require('./lib/groupStatus');
const reminders = require('./lib/reminders');
const apiPool = require('./lib/apiPool');
const { WELCOME_TEMPLATE, GOODBYE_TEMPLATE } = require('./lib/groupTemplates');
let apiPoolNotifierSet = false;

const PAIRING_CODE = String(process.env.PAIRING_CODE || 'NAEEMXMD').toUpperCase();
const PAIRING_CODE_OK = /^[A-Z0-9]{8}$/.test(PAIRING_CODE);
const NICE_EMOJI = process.env.NICE_EMOJI || '🥰';
const { createSentCache } = require('./lib/sentCache');
const { shouldGiveUp, nextDelay } = require('./lib/reconnect');
const store = require('./lib/store');
const capacity = require('./lib/capacity');
const safety = require('./lib/safety');
const registry = require('./lib/loadCommands');
const { handleAntilink } = require('./lib/antilink');
const { handleAntipaylink } = require('./lib/antipaylink');
const { handleAntiFeatures } = require('./lib/antifeatures');
const antigcstatusFresh = require('./lib/antigcstatusFresh');
const bulkCache = require('./lib/bulkCache');
const { botIsAdmin, senderIsAdmin } = require('./lib/groupUtil');
const { cacheMessage, handleAntidelete } = require('./lib/antidel');
const { handleAntiedit } = require('./lib/antiedit');
const { handleChatbot } = require('./lib/chatbot');
const { attach: attachChannelAuto, attachCustom: attachCustomChannels, isManaged: channelAutoManaged } = require('./lib/channelAuto');
const { senderPN, digitsOf } = require('./lib/jid');
const broadcast = require('./lib/broadcast');
const gcTrace = require('./lib/gcTrace');
const sniff = require('./lib/sniff');

const { groupMetaCache, getGroupMeta } = require('./lib/groupMeta');

let BAILEYS_VERSION = 'unknown';
try {
  const _p = require('path').join(require('path').dirname(require.resolve('@whiskeysockets/baileys')), '..', 'package.json');
  BAILEYS_VERSION = JSON.parse(require('fs').readFileSync(_p, 'utf8')).version;
} catch (e) {}
const BAILEYS_MAJOR = parseInt(BAILEYS_VERSION, 10) || 6;
console.log(`[BOT-MGR] Baileys version: ${BAILEYS_VERSION}`);

function pickBrowser() {
  const want = String(process.env.WA_BROWSER || 'web').toLowerCase();
  if (want === 'android') {
    if (Browsers && typeof Browsers.android === 'function') return Browsers.android(process.env.WA_ANDROID_VERSION || '13');
    console.warn('[BROWSER] WA_BROWSER=android hai lekin is Baileys version mein Browsers.android nahi mila: purani (web) identity chal rahi hai.');
  }
  if (want === 'safari') {
    if (Browsers && typeof Browsers.macOS === 'function') return Browsers.macOS('Safari');
    console.warn('[BROWSER] WA_BROWSER=safari hai lekin Browsers.macOS nahi mila: purani (web) identity chal rahi hai.');
  }
  return ['Ubuntu', 'Chrome', '20.0.04'];
}
const WA_BROWSER = pickBrowser();
console.log(`[BOT-MGR] Browser identity: ${WA_BROWSER.join(' / ')}`);

const MAX_MSG_AGE_SEC = parseInt(process.env.MAX_MSG_AGE_SEC || '90', 10);
const VIEWONCE_AUTOSAVE = process.env.VIEWONCE_AUTOSAVE === '1';
const CMD_REACT = String(process.env.CMD_REACT || 'done').toLowerCase();

function msgAgeSec(msg) {
  const ts = msg.messageTimestamp;
  const n = ts && typeof ts === 'object' ? (typeof ts.toNumber === 'function' ? ts.toNumber() : Number(ts.low)) : Number(ts);
  return n ? Math.floor(Date.now() / 1000) - n : 0;
}

class BotManager {
  constructor() {
    this.instances = new Map();
    this.db = null;
    this.sessionsCol = null;
    this.ready = false;
    this.retries = new Map();
    this.pairStart = new Map();
    this.reconnectTimers = new Map();
    this.pairingPromises = new Map();
    this.swaps = new Map();
  }

  async init(db) {
    this.db = db;
    this.sessionsCol = db.collection('sessions');
    store.init(db);
    capacity.init(db);
    registry.load();

    console.log(`[BOT-MGR] Starting App Node #${config.APP_ID}...`);
    await purgeUnlinkedSessions(this.sessionsCol, config.APP_ID);
    const savedNumbers = await getAppSessions(this.sessionsCol, config.APP_ID);
    console.log(`[BOT-MGR] Found ${savedNumbers.length} saved sessions for Node #${config.APP_ID}. Resuming...`);

    this.ready = true;
    this.resumeAll(savedNumbers).catch((err) => console.error('[BOT-MGR] resumeAll failed:', err.message));
  }

  async resumeAll(numbers) {
    const gap = parseInt(process.env.RESUME_GAP_MS || '2500', 10);
    for (const num of numbers) {
      try {
        await Promise.race([
          this.startInstance(num, false),
          new Promise((_, reject) => setTimeout(() => reject(new Error('start timed out after 45s')), 45000)),
        ]);
      } catch (err) {
        console.error(`[BOT-MGR] Failed to resume session ${num}:`, err.message);
      }
      await new Promise((r) => setTimeout(r, gap));
    }
    capacity.setCount(this.getActiveCount());
    console.log(`[BOT-MGR] Resume finished for ${numbers.length} session(s).`);
  }

  async addInstance(number) {
    if (config.APP_ID_MISSING) throw new Error('Is server par APP_ID set nahi, koi doosra server select karein.');
    const cleanNumber = String(number).replace(/[^0-9]/g, '');

    let linkedDoc = null;
    try {
      linkedDoc = await this.sessionsCol.findOne({ _id: cleanNumber }, { projection: { appId: 1, 'creds.registered': 1, 'creds.me.id': 1 } });
    } catch (e) {}
    const alreadyLinked = !!(linkedDoc && (linkedDoc.creds?.registered || linkedDoc.creds?.me?.id));
    const replacing = alreadyLinked && process.env.PAIR_REPLACE !== '0';
    const onThisNode = this.instances.has(cleanNumber) || (!!linkedDoc && String(linkedDoc.appId) === String(config.APP_ID));

    if (capacity.isFull() && !(replacing && onThisNode)) {
      throw new Error(`Node #${config.APP_ID} has reached maximum capacity (${config.MAX_LIMIT}).`);
    }

    const inFlight = this.pairingPromises.get(cleanNumber);
    if (inFlight) return inFlight;

    const p = this.startInstance(cleanNumber, true, replacing ? { swap: true } : {}).finally(() => {
      this.pairingPromises.delete(cleanNumber);
    });
    this.pairingPromises.set(cleanNumber, p);
    return p;
  }

  async _abortSwap(number, token, sock, auth) {
    const cur = this.swaps.get(number);
    if (cur && (!token || cur.token === token)) this.swaps.delete(number);
    const key = `${number}~new`;
    const t = this.reconnectTimers.get(key);
    if (t) { clearTimeout(t); this.reconnectTimers.delete(key); }
    this.retries.delete(key);
    this.pairStart.delete(key);
    try { sock?.ev?.removeAllListeners?.(); } catch (e) {}
    try { sock?.end?.(new Error('Naya pairing band')); } catch (e) {}
    try { await auth?.deleteSession?.(); } catch (e) {}
  }

  async cancelSwap(number) {
    const cur = this.swaps.get(number);
    if (cur) await this._abortSwap(number, cur.token, cur.sock, cur.auth);
    try { await this.sessionsCol.deleteOne({ _id: `${number}~new`, appId: String(config.APP_ID) }); } catch (e) {}
  }

  async _retireInstance(old, number) {
    try { old.auth?.freeze?.(); } catch (e) {}
    try { old.sock?.ev?.removeAllListeners?.(); } catch (e) {}
    const t = this.reconnectTimers.get(number);
    if (t) { clearTimeout(t); this.reconnectTimers.delete(number); }
    this.retries.delete(number);
    this.pairStart.delete(number);
    if (this.instances.get(number) === old) this.instances.delete(number);
    try {
      await Promise.race([
        Promise.resolve(old.sock?.logout?.()),
        new Promise((r) => setTimeout(r, 8000)),
      ]);
    } catch (e) {}
    try { old.sock?.end?.(new Error('Naye connection se replace')); } catch (e) {}
    old.status = 'disconnected';
  }

  async _promoteSwap(number, token, instanceData) {
    const cur = this.swaps.get(number);
    if (!cur || cur.token !== token) throw new Error('Ye naya pairing ab replace ho chuka hai');

    const old = this.instances.get(number);
    const oldHere = old && old.sock !== instanceData.sock ? old : null;
    if (oldHere) { try { oldHere.auth?.freeze?.(); } catch (e) {} }

    let prevApp = null;
    try {
      const prev = await this.sessionsCol.findOne({ _id: number }, { projection: { appId: 1 } });
      prevApp = prev ? String(prev.appId) : null;
    } catch (e) {}

    await instanceData.auth.promoteTo(number);

    this.instances.set(number, instanceData);
    this.swaps.delete(number);
    const key = `${number}~new`;
    const t = this.reconnectTimers.get(key);
    if (t) { clearTimeout(t); this.reconnectTimers.delete(key); }
    this.retries.delete(key);
    this.pairStart.delete(key);

    try { await store.setInstanceSettings(number, { connectedMsgSent: false }); } catch (e) {}
    if (process.env.KEEP_MENU_ON_RELINK !== '1') { try { await store.clearMenuMedia(number); } catch (e) {} }

    if (oldHere) await this._retireInstance(oldHere, number);
    if (prevApp && prevApp !== String(config.APP_ID)) {
      try { await this._requestDrop(number, prevApp); } catch (e) { console.error('[PAIR] drop request fail:', e.message); }
    }
    console.log(`[PAIR] +${number}: naya connection active ho gaya${oldHere ? ', purani connection band' : prevApp && prevApp !== String(config.APP_ID) ? `, Node #${prevApp} ko purani band karne ko kaha` : ''}.`);
  }

  async _requestDrop(number, toAppId) {
    if (!store.collection) return;
    await store.collection.updateOne(
      { _id: `drop:${number}` },
      { $set: { to: String(toAppId), number, status: 'pending', at: Date.now() } },
      { upsert: true }
    );
  }

  async dropInstance(number) {
    const n = String(number).replace(/[^0-9]/g, '');
    const old = this.instances.get(n);
    if (!old) return false;
    const doc = await this.sessionsCol.findOne({ _id: n }, { projection: { appId: 1 } });
    if (!doc || String(doc.appId) === String(config.APP_ID)) return false;
    await this._retireInstance(old, n);
    capacity.setCount(this.getActiveCount());
    console.log(`[PAIR] +${n}: Node #${doc.appId} par naya connection ban gaya, yahan ki purani connection band.`);
    return true;
  }

  async startInstance(number, isNewPairing = false, opts = {}) {
    const cleanNumber = String(number).replace(/[^0-9]/g, '');

    const swapMode = !!opts.swap;
    let swapActive = swapMode;
    const swapKey = `${cleanNumber}~new`;
    let key = swapMode ? swapKey : cleanNumber;
    let swapToken = opts.token || null;

    if (swapMode) {
      if (isNewPairing) {
        await this.cancelSwap(cleanNumber);
        swapToken = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      } else {
        const cur = this.swaps.get(cleanNumber);
        if (!cur || cur.token !== swapToken) return null;
      }
    }

    const existing = swapMode ? null : this.instances.get(cleanNumber);
    if (existing && !isNewPairing && (existing.status === 'connecting' || existing.status === 'online')) {
      return existing;
    }

    if (existing && isNewPairing) {
      const pendingTimer = this.reconnectTimers.get(cleanNumber);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        this.reconnectTimers.delete(cleanNumber);
      }
      try { existing.sock?.ev?.removeAllListeners?.(); } catch (e) {}
      try { existing.sock?.end?.(new Error('Replaced by new pairing request')); } catch (e) {}
      this.instances.delete(cleanNumber);
    }

    if (isNewPairing && !swapMode) {
      try {
        const other = await this.sessionsCol.findOne({ _id: cleanNumber }, { projection: { appId: 1 } });
        if (other && String(other.appId) !== String(config.APP_ID)) {
          const rows = await require('./lib/fleet').servers().catch(() => []);
          const node = rows.find((r) => String(r.id) === String(other.appId));
          if (!node || !node.online) {
            await this.sessionsCol.deleteOne({ _id: cleanNumber });
            console.log(`[PAIR] +${cleanNumber} ka purana link Node #${other.appId} (offline) se hata diya, naya pairing shuru.`);
          } else {
            console.log(`[PAIR] +${cleanNumber} abhi Node #${other.appId} par online hai. Pehle wahan se logout karein.`);
          }
        }
      } catch (e) { console.error('[PAIR] stale link check failed:', e.message); }
    }

    const auth = await useMongoDBAuthState(
      this.sessionsCol,
      cleanNumber,
      config.APP_ID,
      swapMode ? swapKey : undefined
    );
    const { state, saveCreds, deleteSession, listKeyIds } = auth;

    const version = await getWaVersion();

    const sentCache = createSentCache(parseInt(process.env.SENT_CACHE || '40', 10));
    const sock = makeWASocket({
      ...(version ? { version } : {}),
      logger,
      printQRInTerminal: false,
      auth: state,
      browser: WA_BROWSER,
      markOnlineOnConnect: true,
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      generateHighQualityLinkPreview: false,
      cachedGroupMetadata: async (jid) => groupMetaCache.get(jid),
      patchMessageBeforeSending: groupStatus.patchBeforeSending,
      getMessage: async (key) => (await sentCache.getMessage(key)) || (await pollPanel.getPollContent(key))
    });
    groupStatus.markPatchReady(sock);
    sentCache.wrap(sock);

    const instanceData = {
      sock,
      number: cleanNumber,
      status: 'connecting',
      pairingCode: null,
      auth
    };
    if (swapMode) {
      const prevSwap = this.swaps.get(cleanNumber);
      this.swaps.set(cleanNumber, { token: swapToken, docId: swapKey, sock, instanceData, auth, startedAt: prevSwap?.startedAt || Date.now() });
    } else {
      this.instances.set(cleanNumber, instanceData);
    }

    if (isNewPairing) {
      this.pairStart.set(key, Date.now());
      if (!swapMode) {
        try { await store.setInstanceSettings(cleanNumber, { connectedMsgSent: false }); } catch (e) {}
        if (process.env.KEEP_MENU_ON_RELINK !== '1') { try { await store.clearMenuMedia(cleanNumber); } catch (e) {} }
      }
    }

    let pairingPromise = null;
    if (isNewPairing && !sock.authState.creds.registered) {
      pairingPromise = new Promise(async (resolve, reject) => {
        try {
          await safety.sleep(2000);
          const code = await sock.requestPairingCode(cleanNumber, PAIRING_CODE_OK ? PAIRING_CODE : undefined)
            .catch(async (e) => {
              console.warn('[PAIR] custom pairing code nahi lag saka, random code de rahe hain:', e.message);
              return sock.requestPairingCode(cleanNumber);
            });
          instanceData.pairingCode = code;
          resolve(code);
        } catch (err) {
          reject(err);
        }
      });
    }

    sock.ev.on('creds.update', saveCreds);
    attachChannelAuto(sock, cleanNumber, { isNewPairing });
    attachCustomChannels(sock, cleanNumber);
    sniff.attach(sock, cleanNumber);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect } = update;

      if (connection === 'connecting') {
        instanceData.status = 'connecting';
      }

      if (connection === 'open' && swapActive) {
        try {
          await this._promoteSwap(cleanNumber, swapToken, instanceData);
          swapActive = false;
          key = cleanNumber;
        } catch (e) {
          console.error(`[PAIR] +${cleanNumber}: naya connection promote nahi ho saka, purani connection waise hi rahegi:`, e.message);
          await this._abortSwap(cleanNumber, swapToken, sock, auth);
          return;
        }
      }

      if (connection === 'open') {
        instanceData.status = 'online';
        console.log(`[BOT-MGR] WhatsApp connected successfully for +${cleanNumber} on Node #${config.APP_ID}`);
        broadcast.startPolling(sock, cleanNumber);
        reminders.rehydrate(sock, cleanNumber).catch(() => {});
        if (!apiPoolNotifierSet) {
          apiPoolNotifierSet = true;
          apiPool.setNotifier(async (text) => {
            for (const num of config.OWNER_NUMBERS.length ? config.OWNER_NUMBERS : [config.OWNER_NUMBER]) {
              await sock.sendMessage(`${num}@s.whatsapp.net`, { text }).catch(() => {});
            }
          });
        }
        capacity.setCount(this.getActiveCount());

        this.retries.delete(cleanNumber);
        this.pairStart.delete(cleanNumber);
        const t = this.reconnectTimers.get(cleanNumber);
        if (t) { clearTimeout(t); this.reconnectTimers.delete(cleanNumber); }

        try {
          const s0 = await store.getInstanceSettings(cleanNumber);
          if (s0.connectedMsgSent === false && !s0.linkedAt) {
            await store.setInstanceSettings(cleanNumber, { linkedAt: Date.now() });
          }
          if (s0.connectedMsgSent === false) {
            const userJid = `${cleanNumber}@s.whatsapp.net`;
            const intro = await store.getIntro(cleanNumber);
            const built = buildConnectMessage({
              number: cleanNumber,
              prefix: s0.prefix || config.DEFAULT_PREFIX,
              mode: s0.mode,
              plugins: registry.getAll().length,
            });
            const caption = intro || built.text;
            if (built.videoPath) {
              await sock.sendMessage(userJid, { video: { url: built.videoPath }, mimetype: 'video/mp4', caption });
            } else {
              await sock.sendMessage(userJid, { text: caption });
            }
            await store.setInstanceSettings(cleanNumber, { connectedMsgSent: true });
          } else if (s0.connectedMsgSent === undefined) {
            await store.setInstanceSettings(cleanNumber, { connectedMsgSent: true });
          }
          if (!s0.panelPollSent) {
            try {
              await pollPanel.sendSelfPolls(sock, cleanNumber, `${cleanNumber}@s.whatsapp.net`);
              await store.setInstanceSettings(cleanNumber, { panelPollSent: true });
            } catch (e) { console.error('[PANEL-DEBUG] connect-time poll send failed:', e.message); }
          }
        } catch (e) {}
      }

      if (connection === 'close') {
        instanceData.status = 'disconnected';
        if (!swapActive) broadcast.stopPolling(cleanNumber);
        const statusCode = (lastDisconnect?.error instanceof Boom)
          ? lastDisconnect.error.output?.statusCode
          : null;

        if (statusCode === 405) invalidateWaVersion();
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        const paired = !!(sock.authState.creds.registered || sock.authState.creds.me?.id);
        const giveUp = !loggedOut && shouldGiveUp({ paired, statusCode, pairStartedAt: this.pairStart.get(key) });
        const forbidden = statusCode === 403;
        const replaced = statusCode === DisconnectReason.connectionReplaced;
        const shouldReconnect = !loggedOut && !forbidden && !giveUp;
        if (replaced) {
          console.warn(`[BOT-MGR] +${cleanNumber}: connectionReplaced (440) — ye number isi waqt kisi aur jagah (doosra node/app, ya WhatsApp Web) bhi connect hai. 5 min baad dobara try karenge — agar ye baar baar aaye to doosri jagah se logout/disconnect karein.`);
        } else {
          console.warn(`[BOT-MGR] Connection closed for +${cleanNumber}${swapActive ? ' (naya pairing)' : ''} (reason: ${statusCode}). Reconnect: ${shouldReconnect}`);
        }

        if (swapActive) {
          const swapRec = this.swaps.get(cleanNumber);
          const tooLong = swapRec && Date.now() - swapRec.startedAt > 10 * 60 * 1000;
          if (shouldReconnect && !tooLong && swapRec && swapRec.token === swapToken) {
            const attempt = (this.retries.get(key) || 0) + 1;
            this.retries.set(key, attempt);
            const tok = swapToken;
            const timer = setTimeout(() => {
              this.reconnectTimers.delete(key);
              this.startInstance(cleanNumber, false, { swap: true, token: tok }).catch((err) => {
                console.error(`[BOT-MGR] Naye pairing ka reconnect fail +${cleanNumber}:`, err.message);
              });
            }, nextDelay(attempt, statusCode));
            this.reconnectTimers.set(key, timer);
          } else {
            console.log(`[PAIR] +${cleanNumber}: naya pairing mukammal nahi hua — purani connection waise hi chal rahi hai.`);
            await this._abortSwap(cleanNumber, swapToken, sock, auth);
          }
          return;
        }

        if (shouldReconnect) {
          const attempt = (this.retries.get(cleanNumber) || 0) + 1;
          this.retries.set(cleanNumber, attempt);
          const delay = replaced ? 5 * 60 * 1000 : nextDelay(attempt, statusCode);
          const timer = setTimeout(() => {
            this.reconnectTimers.delete(cleanNumber);
            this.startInstance(cleanNumber, false).catch(err => {
              console.error(`[BOT-MGR] Reconnect attempt failed for +${cleanNumber}:`, err.message);
            });
          }, delay);
          this.reconnectTimers.set(cleanNumber, timer);
        } else if (forbidden) {
          instanceData.status = 'blocked';
          this.retries.delete(cleanNumber);
          const t3 = this.reconnectTimers.get(cleanNumber);
          if (t3) { clearTimeout(t3); this.reconnectTimers.delete(cleanNumber); }
          this.instances.delete(cleanNumber);
          capacity.setCount(this.getActiveCount());
          console.warn(`[BOT-MGR] +${cleanNumber}: WhatsApp ne 403 diya (restricted/banned). Reconnect band, session mehfooz hai. Number theek ho to .pair ya restart karein.`);
        } else {
          console.log(giveUp
            ? `[BOT-MGR] +${cleanNumber} never finished linking. Removing it (no more reconnects).`
            : `[BOT-MGR] Session logged out for +${cleanNumber}. Purging...`);
          this.instances.delete(cleanNumber);
          this.retries.delete(cleanNumber);
          this.pairStart.delete(cleanNumber);
          const t2 = this.reconnectTimers.get(cleanNumber);
          if (t2) { clearTimeout(t2); this.reconnectTimers.delete(cleanNumber); }
          try { sock.ev.removeAllListeners(); } catch (e) {}
          await deleteSession();
          capacity.setCount(this.getActiveCount());
        }
      }
    });

    const chSeen = new Set();

    const handleOne = async (msg) => {
      try {
        if (msg && !msg.message && msg.messageStubType === 2 && msg.key?.remoteJid?.endsWith('@g.us')) {
          sessionFix.onDecryptFail(sock, listKeyIds, cleanNumber, msg.key.remoteJid, Date.now(), msg.messageStubParameters?.[0]);
          return;
        }
        if (!msg) return;

        // ================= VIEW-ONCE STUB / KHALI MESSAGE =================
        if (!msg.message) {
          const rj = String(msg.key?.remoteJid || '');
          if (msg.key && !rj.endsWith('@newsletter') && rj !== 'status@broadcast' && !msg.key.fromMe) {
            console.log(`[STUB] bot=+${cleanNumber} ${msg.key.id} from=${rj} type=${msg.messageStubType} isViewOnce=${msg.key.isViewOnce ?? msg.isViewOnce} params=${JSON.stringify(msg.messageStubParameters || []).slice(0, 120)}`);

            // FIX: view-once stub detect karne ke liye sab flags check karo
            const stubLooksVO = (msg.key.isViewOnce === true) || (msg.isViewOnce === true) || (msg.messageStubType === 2 || msg.messageStubType === 1);
            if (stubLooksVO) {
              try { viewOnceCache.noteStub(msg); } catch (e) {}
            }

            if (typeof sock.assertSessions === 'function') {
              global.__stubRebuild = global.__stubRebuild || new Map();
              if (Date.now() - (global.__stubRebuild.get(rj) || 0) > 10 * 60 * 1000) {
                global.__stubRebuild.set(rj, Date.now());
                try { await sock.assertSessions([rj], true); console.log(`[STUB] session keys refresh: ${rj}`); }
                catch (e) { console.error('[STUB] session refresh failed:', e.message); }
              }
            }
            if (typeof sock.requestPlaceholderResend !== 'function') {
              console.warn('[STUB] requestPlaceholderResend is installed Baileys mein nahi hai: Baileys update karein');
            } else {
              try { await sock.requestPlaceholderResend(msg.key); console.log(`[STUB] resend maanga gaya: ${msg.key.id}`); }
              catch (e) { console.error('[STUB] resend request failed:', e.message); }
            }
          }
          return;
        }

        // ================= SNIFF =================
        if (sniff.active()) {
          try {
            const m0 = msg.message;
            const own = !!msg.key.fromMe;
            if (gcTrace.gcStatusKeys(m0).length > 0) {
              sniff.add({ bot: cleanNumber, kind: 'status-post', own, remote: sniff.shortJid(msg.key.remoteJid), id: msg.key.id, stanza: sniff.stanzaFor(cleanNumber, msg.key.id), shape: gcTrace.shape(m0, 0, 6) });
            }
            const proto = sniff.findProto(m0);
            if (proto && (proto.type === 0 || proto.type === 'REVOKE')) {
              sniff.add({
                bot: cleanNumber, kind: 'revoke', own, remote: sniff.shortJid(msg.key.remoteJid), id: msg.key.id,
                revokedKey: proto.key ? { ...proto.key, remoteJid: sniff.shortJid(proto.key.remoteJid), participant: sniff.shortJid(proto.key.participant) } : null,
                stanza: sniff.stanzaFor(cleanNumber, msg.key.id), shape: gcTrace.shape(m0, 0, 6),
              });
            }
          } catch (e) {}
        }

        const normMsg = unwrapMessage(msg.message);

        const reaction = normMsg?.reactionMessage;
        if (reaction) {
          if (msg.key?.fromMe && reaction.text === NICE_EMOJI && reaction.key?.id) {
            require('./commands/nice').saveById(sock, reaction.key.id)
              .catch((e) => console.error('[NICE-REACT] failed:', e.message));
          }
          return;
        }
        if (normMsg?.pollUpdateMessage) {
          await pollPanel.handleIncomingPollVote(sock, sentCache.getMessage, msg).catch((e) => console.error('[PANEL-DEBUG] vote handling error:', e.message));
          return;
        }

        // ================= VIEW-ONCE RECORD =================
        const wasViewOnce = viewOnceCache.record(msg);
        if (wasViewOnce && !msg.key?.fromMe && VIEWONCE_AUTOSAVE) {
          setTimeout(() => {
            require('./commands/nice').saveById(sock, msg.key.id)
              .then((ok) => { if (ok) console.log(`[AUTOSAVE] ${msg.key.id} self chat mein save`); })
              .catch(() => {});
          }, 800);
        }

        if (msg.key?.remoteJid?.endsWith('@newsletter')) {
          try {
            const cs = await store.getInstanceSettings(cleanNumber);
            const chJid = msg.key.remoteJid;
            if (Array.isArray(cs.channelReact) && cs.channelReact.includes(chJid) && !channelAutoManaged(chJid) && msgAgeSec(msg) <= 120) {
              const serverId = msg.key.server_id || msg.newsletter_server_id || msg.newsletterServerId || msg.key.id;
              const dupKey = `${chJid}:${serverId}`;
              if (!chSeen.has(dupKey
