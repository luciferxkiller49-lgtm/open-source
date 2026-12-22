// Shared secrets — ye file git repo mein commit hoti hai (repo private hai, isliye safe).
// Yahan jo bhi value bhar denge, wahi value HAR Heroku app (in sab ~10 bots) khud-ba-khud
// use kar legi, bina har app mein Config Var alag se set kiye.
//
// Priority: agar kisi EK specific app par Heroku Config Var mein wahi naam alag se set hai,
// to Config Var jeetega (yahan ki value sirf tab use hoti hai jab Config Var khaali ho) —
// yani kisi ek app ko custom cookie/key deni ho to Heroku Config Var se override kar sakte hain.
//
// ZAROORI: ye sirf isliye theek hai kyunki repo PRIVATE hai. Agar kabhi repo public karein
// ya kisi naye banday ko access dein, pehle ye poori file khaali kar dein (ya values hata dein).
//
module.exports = {
  // Panel + sab bot apps mein BILKUL EK JAISI value honi chahiye (config.js ka apna
  // comment yehi kehta hai) — isi liye yahan rakhna safe aur sahi dono hai.
  PANEL_KEY: 'Allahisthebestcreator',

  // Bot owner ka number (country code ke saath, + ya 00 ke bina). Ek se zyada owner
  // chahiye hon to comma se likhein, sab ko owner-privileges milenge:
  // e.g. '923001234567,923009876543,923001112222'
  OWNER_NUMBER: '923206953771,923218268007,923257799716,923147609290',

  // MongoDB Atlas connection string — sab apps isi database ko share karte hain
  MONGODB_URI: 'mongodb+srv://newer55545_db_user:mtKdVkulpss1X9nn@naeem-md.jthkxgj.mongodb.net/',

  // Jo WhatsApp channels naye pair hone par auto-follow hone chahiye — comma se separate,
  // pehla link "main" channel samjha jata hai (menu mein dikhta hai).
  // ZAROORI: ye poori list hai (purane 9 + yahan jo bhi naya add karna ho) — agar sirf
  // naya link likh kar purane hata denge, to purane 9 channels auto-follow hona BAND ho
  // jayega (ye value poori tarah replace karti hai, add nahi). Naya channel add karna ho
  // to isi list ke AAKHIR mein ek aur link, comma laga kar, jod dein.
  CHANNEL_INVITES: [
    'https://whatsapp.com/channel/0029VbDr7L0Chq6KglTFUk16',
    'https://whatsapp.com/channel/0029Vb8uBP0HFxOyA9xGXC2S',
    'https://whatsapp.com/channel/0029Vb8pZ9CHVvTi56wgy40Q',
    'https://whatsapp.com/channel/0029VbDtvePDp2Q45xfSpA0k',
    'https://whatsapp.com/channel/0029VbD5jb61nozCAHIIQE0J',
    'https://whatsapp.com/channel/0029VbE63yoGpLHMT1ikDA0W',
    'https://whatsapp.com/channel/0029Vb9L0jRDDmFMZqKhyn33',
    'https://whatsapp.com/channel/0029Vb9DE5YA89Mbs6DwXu2w',
    'https://whatsapp.com/channel/0029Vb8fl8C9mrGWKx2e5s0Q',
    'https://whatsapp.com/channel/0029VbE4EKhEwEjoLADStP2s',
    'https://whatsapp.com/channel/0029VbEReDMCRs1sFnOEsq0f',
    'https://whatsapp.com/channel/0029VbDeYWU23n3ZIKEqxX3t',
    'https://whatsapp.com/channel/0029VbEXNRaLY6dF8TtMOI3L',
    'https://whatsapp.com/channel/0029Vb9RJsz3rZZVKTxdrJ0I',
  ].join(','),

  // youtube.com se li hui logged-in cookie — .song/.play/.video download ke liye
  // (Heroku ka IP kabhi "bot jaisa" lage to ye help karti hai). Expire ho sakti hai,
  // tab dobara nayi copy karni hogi.

  // Optional bonus downloader — bina iske bhi .song/.play/.video chalta hai (code-only
  // tareeqa default hai), ye sirf extra reliability ke liye hai agar key ho to.
  //
  YOUTUBE_COOKIE: '__Secure-YNID=CtoBCAUSjAEBrdpOCRJ90cwn37wgVsQKWLnUmHvtaMUDeH6uZXgI-QPaBn59YnBSXzn5SySrlzh0d66wMWPyn7I9q-vhHXZaZ-25nHGegLxvG2iQ8xxTInkXU-VzquW8fcdSJoFC71LwOSEUp9ybrCjQe1kXCyCmN_lgytaflC8f1kOkNltfq6yLepyx8LZTO6XamygFMkUBzx8w6gvkHCIGZJXpJGhvqgIJQrttsRZUzXSQEipsV4D8G4XyADa6PETjNz_IDAhpDJUN3DOsq5nwxSp84DYBE80HNAk; YSC=dVN_phQcmxk; VISITOR_INFO1_LIVE=dpoCcxp9-lk; VISITOR_PRIVACY_METADATA=CgJQSxIEGgAgDg%3D%3D; __Secure-ROLLOUT_TOKEN=CLCnnPzV1sbkpQEQ2ajD_Y3kmAMYk4PVpuzmmAM%3D; PREF=tz=Asia.Karachi&f6=40000000&f7=100; GPS=1; __Secure-1PSIDTS=sidts-CjUBHe78gQCaH8JDm1X_u1wgPnZz2aIsnRdmP28ODAwxhGpOLmz3e5qMt5E2rOpw4meM0UqReRAA; __Secure-3PSIDTS=sidts-CjUBHe78gQCaH8JDm1X_u1wgPnZz2aIsnRdmP28ODAwxhGpOLmz3e5qMt5E2rOpw4meM0UqReRAA; HSID=A77mOgUFAJwHSPtOd; SSID=AMsDw-lNRNMo4JEsE; APISID=UIfeUKghGGD3HLUu/ALk-68dwZ2pF7aAP7; SAPISID=DCV_b0OlIfupGxYv/AgaBDXbKbxCtv8U4d; __Secure-1PAPISID=DCV_b0OlIfupGxYv/AgaBDXbKbxCtv8U4d; __Secure-3PAPISID=DCV_b0OlIfupGxYv/AgaBDXbKbxCtv8U4d; SID=g.a000GAkq3JcXlgB2QkETD_7Ncsn8f_jckNXyrfUqXKea7_EDnwX0FzyYK6a9c1iGEoyaHJdz-QACgYKAY4SARQSFQHGX2Mihq7Etv9ns8UgcwaaaleEfBoVAUF8yKrW_7BrTBF-moFf0hFBvPHs0076; __Secure-1PSID=g.a000GAkq3JcXlgB2QkETD_7Ncsn8f_jckNXyrfUqXKea7_EDnwX0cJhTPh5glsyjh9wS3VtE3AACgYKAU4SARQSFQHGX2MiSzHrbZYuSu_wtp447RAW6RoVAUF8yKpuEo8-QPOPMT4Z4ePw_9oQ0076; __Secure-3PSID=g.a000GAkq3JcXlgB2QkETD_7Ncsn8f_jckNXyrfUqXKea7_EDnwX0hC28ibUjniV1wqe3SAuCbwACgYKAU4SARQSFQHGX2Midv-jUqWXgCiMhyHH44UN5hoVAUF8yKrC7rlli7QEQHKg1ixGHoqc0076; LOGIN_INFO=AOBL9VMwRQIgDl6W6BOoHMIcl6JptJLlKiBzd2gOq58zzhi_5fb5FP4CIQD54Fy-dQJPekqme0PQX4f4R7GF2GGUa15qZUXL5QFWNQ:QUM4OGxNYk02b2YzbjRKb18wckcwZmc5dnRsbE01S3lycVZqbGJNRll3emZQcFdMUzNQdzNQai16ekR6S2hjZE1zWmp0RFVLeWV2amtDSHM1MFJzYUp2dEV3YVpFNmVTUFRob3VOWmRyQ0E3dXY4OVlVVERVWTdXUWtMbWkyNXJKUmRUNndFQTZ3VFQ1RXFXa3RZMnlBWlJnaG1uNXVzSkN3; SIDCC=APD_SKFRyFSe_gZJRQgVuTDauicBfVZmcu2rg8H-cPI8s6FEm4QqyhQxw8qOM1f777vmeer8; __Secure-1PSIDCC=APD_SKE5542DHoRO0KMWeldHvRS7EFq6lRs-zhecLlCKYpJodhIpqB1qym8tSabJU5dr4yNf5A; __Secure-3PSIDCC=APD_SKG8sRl4-ZsgqLnMp7rwBUc1-hJ8s9dvd0LasWPOXfZQZuXdB-HTnxtxrRF6qayDbbbf';
  // 10 free-quota keys: lib/apiPool.js ye already (koi code-change nahi chahiye) rotate
  // karta hai — ek key quota khatam/fail ho to khud agli try karta hai. Jitni keys hon
  // utni bhar dein (1 se 10 tak), khaali chhodi hui slots ignore ho jati hain.
  FASTSAVER_API_KEY_1: 'fs_sk_6n1x9n2j9z9y8c9r5q8m1o7x8i4d',
  FASTSAVER_API_KEY_2: 'fs_sk_0h7v9i1s6a3l2v1e2n4t4t7l3u6z',
  FASTSAVER_API_KEY_3: 'fs_sk_1k8g3z1w5p1h8o8u4v7o9q3a7y8a',
  FASTSAVER_API_KEY_4: 'fs_sk_6n1x9n2j9z9y8c9r5q8m1o7x8i4d',
  FASTSAVER_API_KEY_5: 'fs_sk_8j5a6z0l2r8o1s1i5b2x1h6c2r6a',
  FASTSAVER_API_KEY_6: 'fs_sk_1o1a7o5q0f8i0o0f4q4n5b2k5y9u',
  FASTSAVER_API_KEY_7: 'fs_sk_7p8h8w2x4k6l5w0j1i2z8e9t1v4g',
  FASTSAVER_API_KEY_8: 'fs_sk_5j9u2m7j8w4t2i2a6s1r9x7s1m0t',
  FASTSAVER_API_KEY_9: 'fs_sk_3g8w5q8j0b8y4q1h2l5u9t7o5v7r',
  FASTSAVER_API_KEY_10: '',

  // Agar .ai / chatbot feature OpenAI use karta hai
  OPENAI_API_KEY: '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',
};
