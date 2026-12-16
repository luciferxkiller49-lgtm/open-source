// Encode/decode jaisi commands ke liye: pehle ek heading wala message (signature ke saath),
// phir SIRF natija alag message mein (signature aur label ke baghair) — taake copy karne par sirf natija aaye.
async function sendCopyable(sock, from, title, result, quoted) {
  try {
    await sock.sendMessage(from, { text: title }, quoted ? { quoted } : undefined);
  } catch (e) {
    await sock.sendMessage(from, { text: title });
  }
  // __noSign: lib/signature.js is message par signature nahi lagata
  return sock.sendMessage(from, { text: String(result), __noSign: true });
}

module.exports = { sendCopyable };
