import { createBot } from './bot.js';

const bot = createBot();

bot.start({
  onStart: (info) => {
    console.log(`Codexgram bot started as @${info.username}`);
  }
});
