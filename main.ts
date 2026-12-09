// Pump.fun 6H Paper Bot Sprint entry: a confirmed-momentum bot with fast
// exits (see strategy.ts). The grader runs `node /bot/main.ts`; the SDK shim
// in vendor/ is the kit's sdk/ts/makefun-bot.ts, vendored byte for byte.

import { runBot } from './vendor/makefun-bot.ts';
import { onBatch } from './strategy.ts';

await runBot({
  onBatch(state, batch) {
    return onBatch(state, batch);
  },
});
