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
        // 👇 YE BLOCK ADD KARO (XXX 1 ki jagah naam dikhane ke liye)
        background: {
          id: 'Naeem-MD',                     // <-- yahan apna naam likho
          placeholderArgb: 0xff128c7e,        // WhatsApp green background
          textArgb: 0xffffffff,               // white text
          subtextArgb: 0xffffffff,
        },
      },
    };
