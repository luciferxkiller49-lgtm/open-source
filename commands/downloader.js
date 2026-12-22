const axios = require('axios');
const { Readable } = require('node:stream');
const { createLimiter } = require('../lib/limiter');
const { YtDlp } = require('ytdlp-nodejs');
const fs = require('fs');

const ytdlp = new YtDlp();

// ================= LIMITER =================
const dlLimit = createLimiter(parseInt(process.env.DL_CONCURRENCY || '2', 10));
const DL_TIMEOUT_MS = Math.max(20000, parseInt(process.env.DL_TIMEOUT_MS || '120000', 10));
function withTimeout(promise, ms, label) {
  let t;
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${label || 'Kaam'} mein ${Math.round(ms / 1000)}s se zyada lag gaye, dobara koshish karein.`)), ms); }),
  ]).finally(() => clearTimeout(t));
}

// ================= YOUTUBEI.JS (search ke liye) =================
let Innertube = null;
try {
  ({ Innertube } = require('youtubei.js'));
} catch (e) {}

let ytClientPromise = null;
function getYtClient() {
  if (!Innertube) return null;
  if (!ytClientPromise) {
    const cookie = process.env.YOUTUBE_COOKIE || undefined;
    ytClientPromise = Innertube.create(cookie ? { cookie } : {});
  }
  return ytClientPromise;
}

const CLIENT_CHAIN = ['ANDROID', 'TV_EMBEDDED', 'IOS', 'MWEB', 'WEB'];

async function getInfoWithFallback(yt, videoId) {
  let lastErr;
  for (const client of CLIENT_CHAIN) {
    try {
      return await (client === 'WEB' ? yt.getInfo(videoId) : yt.getInfo(videoId, client));
    } catch (err) {
      console.warn(`[YT] ${client} client failed for ${videoId}:`, err.message);
      lastErr = err;
    }
  }
  throw lastErr;
}

async function resolveVideoId(query) {
  const urlMatch = /(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/))([A-Za-z0-9_-]{11})/.exec(query);
  if (urlMatch) return { id: urlMatch[1] };

  const yt = await getYtClient();
  if (!yt) return null;
  const search = await withTimeout(yt.search(query, { type: 'video' }), 25000, 'YouTube search');
  const list = [...(search?.videos || []), ...(search?.results || [])];
  const first = list.find((r) => r && typeof r.id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(r.id));
  if (!first) return null;
  return { id: first.id, title: first.title?.text || first.title };
}

// ================= YT-DLP (download) =================
function cookiePath() {
  if (fs.existsSync('/app/cookies.txt')) return '/app/cookies.txt';
  if (fs.existsSync('/tmp/cookies.txt')) return '/tmp/cookies.txt';
  return null;
}

// Deno runtime detect karo — buildpack ke baad PATH mein hoga
function denoRuntimeArg() {
  const candidates = [
    '/app/.deno/bin/deno',
    '/app/.heroku/deno/bin/deno',
    '/usr/local/bin/deno',
    '/bin/deno',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return `deno:${p}`;
  }
  return 'deno'; // fallback — PATH se dhund lega
}

async function downloadAudio(videoId) {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const ck = cookiePath();
  const stamp = Date.now();
  const outPattern = `/tmp/audio_${stamp}.%(ext)s`;
  const deno = denoRuntimeArg();

  const opts = {
    format: 'bestaudio/best',
    output: outPattern,
    addArgs: [
      '--extractor-args', 'youtube:player_client=android,ios',
      '--js-runtimes', deno,
      '--no-playlist',
    ],
  };
  if (ck) opts.cookies = ck;

  await ytdlp.downloadAsync(url, opts);

  const files = fs.readdirSync('/tmp').filter((f) => f.startsWith(`audio_${stamp}`));
  if (!files.length) throw new Error('yt-dlp ne koi audio file download nahi ki');
  const buffer = fs.readFileSync(`/tmp/${files[0]}`);
  try { fs.unlinkSync(`/tmp/${files[0]}`); } catch (e) {}

  return { buffer, title: 'audio', durationSec: 0 };
}

async function downloadVideo(videoId) {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const ck = cookiePath();
  const stamp = Date.now();
  const outPattern = `/tmp/video_${stamp}.%(ext)s`;
  const deno = denoRuntimeArg();

  const opts = {
    format: 'bestvideo+bestaudio/best',
    output: outPattern,
    addArgs: [
      '--extractor-args', 'youtube:player_client=android,ios',
      '--js-runtimes', deno,
      '--no-playlist',
    ],
  };
  if (ck) opts.cookies = ck;

  await ytdlp.downloadAsync(url, opts);

  const files = fs.readdirSync('/tmp').filter((f) => f.startsWith(`video_${stamp}`));
  if (!files.length) throw new Error('yt-dlp ne koi video file download nahi ki');
  const buffer = fs.readFileSync(`/tmp/${files[0]}`);
  try { fs.unlinkSync(`/tmp/${files[0]}`); } catch (e) {}

  return { buffer, title: 'video', durationSec: 0 };
}

// ================= FASTSAVER (optional fallback) =================
const fastsaver = require('../lib/fastsaver');

// ================= SMART DOWNLOAD =================
async function downloadAudioSmart(videoId, titleHint) {
  if (!videoId) throw new Error('Koi video nahi mila, doosra naam ya link try karein.');

  try {
    const r = await downloadAudio(videoId);
    return { buffer: r.buffer, url: null, title: titleHint || r.title, durationSec: r.durationSec };
  } catch (e) {
    console.error('[SONG] yt-dlp fail:', e.message);
  }

  if (fastsaver.hasKeys()) {
    const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;
    try {
      const link = await fastsaver.fetchAudioLink(ytUrl);
      let buffer = null;
      try { buffer = await fastsaver.downloadAudioBuffer(link); }
      catch (e) { console.warn('[SONG] FastSaver file download fail:', e.message); }
      if (buffer) return { buffer, url: null, title: titleHint, durationSec: 0 };
    } catch (fsErr) {
      console.warn('[SONG] FastSaver fail:', fsErr.message);
    }
  }

  throw new Error('Tamam downloaders fail ho gaye (yt-dlp, FastSaver).');
}

async function downloadMediaSmart(videoId, titleHint, format) {
  if (!videoId) throw new Error('Koi video nahi mila, doosra naam ya link try karein.');

  try {
    const r = format === 'video' ? await downloadVideo(videoId) : await downloadAudio(videoId);
    return { buffer: r.buffer, url: null, title: titleHint || r.title, durationSec: r.durationSec };
  } catch (e) {
    console.error(`[${format.toUpperCase()}] yt-dlp fail:`, e.message);
  }

  if (fastsaver.hasKeys()) {
    const ytUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const maxBytes = format === 'video' ? fastsaver.MAX_VIDEO_BYTES : fastsaver.MAX_AUDIO_BYTES;
    try {
      const apiFormat = format === 'video' ? (process.env.FASTSAVER_VIDEO_QUALITY || '480p') : 'audio';
      const link = await fastsaver.fetchMediaLink(ytUrl, apiFormat);
      let buffer = null;
      try { buffer = await fastsaver.downloadMediaBuffer(link, maxBytes); }
      catch (e) { console.warn(`[${format.toUpperCase()}] FastSaver file download fail:`, e.message); }
      if (buffer) return { buffer, url: null, title: titleHint, durationSec: 0 };
    } catch (fsErr) {
      console.warn(`[${format.toUpperCase()}] FastSaver fail:`, fsErr.message);
    }
  }

  throw new Error('Tamam downloaders fail ho gaye (yt-dlp, FastSaver).');
}

// ================= INSTAGRAM =================
const IG_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const IG_HTTP_TIMEOUT = 20000;
const IG_MAX_HTML_BYTES = 5 * 1024 * 1024;

function instagramShortcode(url) {
  const m = /instagram\.com\/(?:[a-zA-Z0-9_.]+\/)?(?:p|reel|tv)\/([A-Za-z0-9_-]+)/.exec(url);
  return m ? m[1] : null;
}

async function resolveInstagramUrl(url) {
  const code = instagramShortcode(url);
  if (!code) throw new Error('Is link se Instagram post/reel ID nahi mil saka — link check karein.');
  const embedUrl = `https://www.instagram.com/p/${code}/embed/captioned/`;
  const { data: html } = await axios.get(embedUrl, {
    headers: { 'User-Agent': IG_UA },
    timeout: IG_HTTP_TIMEOUT,
    maxContentLength: IG_MAX_HTML_BYTES,
    responseType: 'text',
  });
  const unescape = (s) => s.replace(/\\u0026/g, '&').replace(/\\\//g, '/');
  const videoMatch = html.match(/"video_url":"([^"]+)"/) || html.match(/<meta property="og:video" content="([^"]+)"/);
  const imageMatch = html.match(/<meta property="og:image" content="([^"]+)"/) || html.match(/"display_url":"([^"]+)"/);
  const video = videoMatch?.[1] ? unescape(videoMatch[1]) : null;
  const image = imageMatch?.[1] ? unescape(imageMatch[1]) : null;
  if (!video && !image) throw new Error('Koi media nahi mila — post private ho sakta hai (login chahiye) ya page format badal gaya hai.');
  return { video, image };
}

// ================= HELPERS =================
const NOT_READY_MSG = '❌ Is feature ke liye "youtubei.js" package abhi deploy nahi hui. package.json update karke dobara deploy karein.';
const MAX_DURATION_SEC = 15 * 60;
const AUDIO_LIMIT_BYTES = 16 * 1024 * 1024;

function youtubeHint(msg) {
  if (!/login|not a bot|sign in/i.test(String(msg || ''))) return '';
  return '\n\n_yt-dlp download fail ho raha hai. Logs check karein._';
}

async function sendAudioSmart(ctx, buffer, title) {
  const fileName = `${(title || 'audio').slice(0, 60)}.m4a`;
  if (buffer.length > AUDIO_LIMIT_BYTES) {
    await ctx.sock.sendMessage(ctx.from, {
      document: buffer,
      mimetype: 'audio/mp4',
      fileName,
      caption: `📄 *${title || 'Audio'}*\n_(File 16MB se bari hai, is liye document ke taur par bheji gayi hai)_`,
    }, { quoted: ctx.msg });
  } else {
    await ctx.sock.sendMessage(ctx.from, {
      audio: buffer,
      mimetype: 'audio/mp4',
      fileName,
    }, { quoted: ctx.msg });
  }
}

// ================= COMMANDS =================
async function songLike(ctx, suffix) {
  const text = ctx.text || '';
  const isLink = /youtu/i.test(text);
  const query = text && suffix && !isLink ? text + suffix : text;
  const ytmp3 = commands.find((c) => c.name === 'ytmp3');
  return ytmp3.execute({ ...ctx, text: query });
}

async function videoCmd(ctx) {
  if (!ctx.text) return ctx.reply(`Usage: *${ctx.prefix}video <naam ya YouTube link>*`);
  await ctx.react('🎬');
  try {
    const found = await resolveVideoId(ctx.text);
    if (!found) return ctx.reply('❌ Koi result nahi mila, doosra naam ya link try karein.');
    const got = await dlLimit(() => withTimeout(downloadMediaSmart(found.id, found.title, 'video'), DL_TIMEOUT_MS, 'Video download'));
    await ctx.sock.sendMessage(ctx.from, {
      video: got.buffer,
      mimetype: 'video/mp4',
      caption: (got.title || found.title || '').slice(0, 200),
    }, { quoted: ctx.msg });
    await ctx.react('✅');
  } catch (err) {
    console.error('[VIDEO] error:', err.message);
    await ctx.reply(`❌ Video download nahi ho saka: ${err.message}`);
  }
}

const commands = [
  {
    name: 'tiktok',
    aliases: ['tt', 'ttdl'],
    description: 'Download TikTok video without watermark',
    category: 'downloader',
    async execute(ctx) {
      if (!ctx.text || !ctx.text.includes('tiktok.com')) {
        return ctx.reply(`Please provide a valid TikTok link.\nExample: *${ctx.prefix}tiktok https://vm.tiktok.com/xxxxxx*`);
      }
      await ctx.react('⏳');
      try {
        const apiUrl = `https://api.tiklydown.eu.org/api/download?url=${encodeURIComponent(ctx.text)}`;
        const res = await axios.get(apiUrl, { timeout: 12000 });
        const videoUrl = res.data?.video?.noWatermark || res.data?.video?.watermark;
        if (videoUrl) {
          await ctx.sock.sendMessage(ctx.from, {
            video: { url: videoUrl },
            caption: `🎥 *TikTok Video Downloaded*\nTitle: ${res.data.title || 'TikTok'}\nAuthor: ${res.data.author?.name || ''}`
          }, { quoted: ctx.msg });
          await ctx.react('✅');
        } else {
          ctx.reply('❌ Could not fetch video from provided TikTok link.');
        }
      } catch (err) {
        ctx.reply('❌ Failed to process TikTok link: ' + err.message);
      }
    }
  },
  {
    name: 'ytmp3',
    aliases: ['yta', 'song'],
    description: 'Download audio from YouTube (link ya naam se search)',
    category: 'downloader',
    async execute(ctx) {
      if (!ctx.text) return ctx.reply(`Usage: *${ctx.prefix}song <naam ya YouTube link>*`);
      await ctx.react('🎵');
      try {
        const found = await resolveVideoId(ctx.text);
        if (!found) return ctx.reply('❌ Koi result nahi mila, doosra naam ya link try karein.');

        const got = await dlLimit(() => withTimeout(downloadAudioSmart(found.id, found.title), DL_TIMEOUT_MS, 'Audio download'));
        if (got.durationSec > MAX_DURATION_SEC) {
          return ctx.reply(`❌ *${got.title}* 15 minute se lamba hai, chhota gaana try karein.`);
        }

        await sendAudioSmart(ctx, got.buffer, got.title || found.title || 'audio');
        await ctx.react('✅');
      } catch (err) {
        console.error('[YTMP3] error:', err.message);
        const hint = youtubeHint(err.message);
        await ctx.reply(`❌ Audio download nahi ho saka: ${err.message}${hint}`);
      }
    }
  },
  {
    name: 'ytmp4',
    aliases: ['ytv', 'video'],
    description: 'Download video from YouTube (link ya naam se search)',
    category: 'downloader',
    async execute(ctx) {
      if (!ctx.text) return ctx.reply(`Usage: *${ctx.prefix}video <naam ya YouTube link>*`);
      await ctx.react('🎬');
      try {
        const found = await resolveVideoId(ctx.text);
        if (!found) return ctx.reply('❌ Koi result nahi mila, doosra naam ya link try karein.');

        const got = await dlLimit(() => withTimeout(downloadMediaSmart(found.id, found.title, 'video'), DL_TIMEOUT_MS, 'Video download'));
        if (got.durationSec > MAX_DURATION_SEC) {
          return ctx.reply(`❌ *${got.title}* 15 minute se lamba hai, chhoti video try karein.`);
        }

        await ctx.sock.sendMessage(ctx.from, {
          video: got.buffer,
          caption: `🎬 *${got.title || 'YouTube Video'}*`,
        }, { quoted: ctx.msg });
        await ctx.react('✅');
      } catch (err) {
        console.error('[YTMP4] error:', err.message);
        const hint = youtubeHint(err.message);
        await ctx.reply(`❌ Video download nahi ho saka: ${err.message}${hint}`);
      }
    }
  },
  {
    name: 'instagram',
    aliases: ['ig', 'igdl'],
    description: 'Download Instagram reels or posts',
    category: 'downloader',
    async execute(ctx) {
      if (!ctx.text || !ctx.text.includes('instagram.com')) {
        return ctx.reply(`Please provide an Instagram post or reel link.\nExample: *${ctx.prefix}ig https://instagram.com/reel/xxxx*`);
      }
      await ctx.react('📸');
      try {
        const { video, image } = await resolveInstagramUrl(ctx.text);
        if (video) {
          await ctx.sock.sendMessage(ctx.from, { video: { url: video }, caption: '✅ Instagram video' }, { quoted: ctx.msg });
        } else {
          await ctx.sock.sendMessage(ctx.from, { image: { url: image }, caption: '✅ Instagram photo' }, { quoted: ctx.msg });
        }
        await ctx.react('✅');
      } catch (err) {
        console.error('[IG] error:', err.message);
        await ctx.reply(`❌ Instagram download nahi ho saka: ${err.message}\n_Free scrape-based tareeqa hai — Instagram apna page format badal de to ye toot sakta hai._`);
      }
    }
  },
  {
    name: 'play',
    aliases: [],
    description: 'Gaana naam se dhoond kar audio bhejta hai (.song jaisa)',
    category: 'downloader',
    async execute(ctx) { return songLike(ctx, ''); },
  },
  {
    name: 'naat',
    aliases: [],
    description: 'Naat dhoond kar audio bhejta hai',
    category: 'downloader',
    async execute(ctx) { return songLike(ctx, ' naat'); },
  },
  {
    name: 'video',
    aliases: ['ytvideo'],
    description: 'YouTube video naam ya link se bhejta hai',
    category: 'downloader',
    async execute(ctx) { return videoCmd(ctx); },
  },
];

module.exports = commands;s
