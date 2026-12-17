// .antipaylink — payment message ke saath group/channel link rokta hai
// modes: off | warn | kick (delete hata diya kyunke payment message deleteForEveryone nahi hota)
const store = require('../lib/store');

const VALID_MODES = ['off', 'warn', 'kick'];

module.exports = [
  {
    name: 'antipaylink',
    aliases: ['antipay', 'antipayment'],
    description: 'Payment message ke saath group/channel link control: off | warn | kick',
    category: 'group',
    async execute(ctx) {
      const { sock, from, args, isInstanceOwner, isAdmin } = ctx;
      if (!from.endsWith('@g.us')) {
        return sock.sendMessage(from, { text: '❌ Ye command sirf group mein chalti hai.' });
      }
      if (!isInstanceOwner && !isAdmin) {
        return sock.sendMessage(from, { text: '❌ Sirf group admin ya bot owner ye command chala sakta hai.' });
      }

      const mode = (args[0] || '').toLowerCase();
      if (!VALID_MODES.includes(mode)) {
        return sock.sendMessage(from, { text: `Usage: .antipaylink off | warn | kick` });
      }

      await store.setGroupSettings(from, { antipaylink: mode === 'off' ? false : mode });
      return sock.sendMessage(from, { text: `💳 Anti-PayLink is now: *${mode.toUpperCase()}*` });
    },
  },
];
