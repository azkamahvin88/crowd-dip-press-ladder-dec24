// Crowd-dip press ladder: deterministic paper-trading bot for pumpfun-replay/v2.
// The grader runs `node main.ts`; hello arrives first, then one batch per slot,
// and each batch is answered with orders. Strategy lives in strategy.ts.
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
