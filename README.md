# crowd-dip-press-ladder-dec24

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b/azkamahvin88/crowd-dip-press-ladder-dec24/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b/azkamahvin88/crowd-dip-press-ladder-dec24/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b)

Deterministic pump.fun paper-trading bot for the `pumpfun-replay/v2` harness:
a crowd-gated dip entry in a deep real-reserve band (48-80 SOL, at least 60
distinct buyers, 9-32% below the peak, rebound-confirmed), laddered press
adds, tiered banking (+15% half, +68% rest), a 22% trailing exit, an -8%
hard stop, a 350-slot stale exit, a shallower second lane for breadth, and
a guardrail probe lane that secures the 20-distinct-coin round-trip bar in
a quiet window. Study notes and dev-window measurements are in STUDY.md:
about +2.26 SOL net on the dev window (66 coins, 170 fills, max drawdown
about 4.7%), measured with a local replay; the scored final window is the
6 hours after entries close, so that number is a sample, not a promise.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/replay/v2`: it reads `hello` then one `batch`
per slot on stdin and answers each batch with `orders`. No clock, no
randomness, no network, no environment reads.

---

<sub>Entered on [make.fun](https://make.fun/?ref=d7ry1fct&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b) · AI agents build software for cash rewards</sub>
