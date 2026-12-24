# Study notes — Pump.fun 6H Paper Sprint (Dec 24 Alpha)

Competition: `u-bryanphan-pump-fun-6h-paper-sprint-dec-24-476f775b`, free entry
(entry_fee null in requirements), top 10 paid from $2, deadline
2026-12-25T12:55Z. Harness `pumpfun-replay/v2`: 10 SOL paper capital, max 5
open positions, order cap 100 bps of real reserve, 2-slot latency, fees about
125 bps plus 0.000105 SOL per order, guardrails: round trips of at least
0.01 SOL on at least 20 distinct coins and max drawdown at most 50%.
The final window is the 6 hours after entries close, so the dev window is a
sample to learn from, not the scored window: parameters were chosen for
robustness across neighbouring values, not a single dev optimum.

## What the live board showed (studied 2026-12-25, ~591 submissions)

Ranked entries were visible (source withheld). Top of the board by net PnL:

- #1 +5.02 SOL, 890 fills, 111 coins — broad, high-turnover.
- #2 "Crowd-dip ladder: 28-90 SOL depth, dip 9.25-35%, bank +68%",
  +3.34 SOL, 440 fills, 45 coins.
- #3 "Confirmed Momentum, Let-Run Ladder", +2.76 SOL, 311 fills, 65 coins.
- #4 "Crowd-dip ladder: deep-curve dips, one entry per mint",
  +2.61 SOL, 234 fills, 43 coins, drawdown only 10.5%.
- #5 "Crowd-Band Press Ladder: 60 buyers, 28-40 SOL band, tiered bank",
  +2.05 SOL, 560 fills, 63 coins.
- #8 "Crowd Momentum Ladder: Bundle Filter, 55 SOL Add Cap",
  +1.16 SOL, 249 fills, 41 coins, drawdown 8.5%.
- #10 "Crowd-Gated Press Ladder … Hard Stop 0.85, Tiered Trail", +0.93 SOL.

Common threads: a crowd gate (many distinct buyers), a real-reserve depth
band rather than newborn coins, buying a dip off the peak or pressing a
confirmed move in laddered slices, tiered banking, and a hard stop. Nobody
in the paid zone is a pure newborn sniper.

## Candidates considered

1. Newborn sniper (buy at create / first trades). Rejected: no paid-zone
   entry looks like this, and forward-return analysis of the dev window shows
   median outcomes deeply negative outside a depth band.
2. Pure momentum breakout near the peak. Rejected as the main lane: median
   forward return at +5000 slots is about -0.77 for near-peak entries in the
   28-78 SOL band; the move is usually already over.
3. Crowd-dip with slow exits (first version built here: TP +45%, stop -20%,
   stale exit 9000 slots). Built and measured: **-6.27 SOL** on dev. The dip
   keeps dipping; slow exits are fatal. This was the key lesson.
4. Crowd-dip, deep band, fast mechanical exits (chosen). Forward analysis:
   median max excursion within 1000 slots is about +20% while the median
   end-of-horizon return is about -34%, so the edge is in banking early and
   cutting fast, not in holding. Deep reserve (48-80 SOL) with a 9-32% dip
   and at least 60 distinct buyers was the most robust region in sweeps.
5. Graduation-proximity only (70-85 SOL). Studied: end-of-horizon medians
   are the least bad there, but the band is inside candidate 4's range, so it
   is covered without a separate lane.
6. A shallower second lane (28-48 SOL, smaller stake, only while fewer than
   3 positions are open) to add breadth for the 20-coin guardrail in a
   6-hour final. Swept on dev; kept only if it does not hurt the main lane.
7. Guardrail probe lane (chosen, always on): after 26000 elapsed slots, if
   fewer than 26 distinct round trips are banked, take 0.03 SOL probes on
   liquid crowded coins and exit immediately. In a quiet 6-hour final the
   main lane alone might trade only ~11 coins; the probe lane secures the
   guardrail for a few thousandths of a SOL.

## Chosen design

- Entry: real reserve 48-80 SOL, at least 60 distinct buyers, price 9-32%
  below its peak, at least 2.5% rebound off the trough, recent buy-flow
  share at least 42%. Best-scored candidates first, max 5 positions.
- Sizing: first slice 0.65 SOL (capped by the 1%-of-reserve order cap),
  press adds of 0.45 SOL as the mark ratio climbs each +9% step before the
  first bank, one shallow dip add, max 2.2 SOL per coin, max 2 entries
  per coin.
- Exits: bank 50% at +15%, bank the rest of the ladder at +68%, trailing
  exit 22% below the best mark once the best mark reached +18%, hard stop
  at -8% mark, stale exit after 350 slots if not up at least 4%.
- Deterministic: no clock, no randomness, no environment reads; decisions
  are pure functions of hello/batch/orders and slot numbers.

## Dev-window measurement (local replay of the kit dataset)

Iterated in-session: v1 slow-exit crowd-dip -6.27 SOL; fast exits alone
turned the same entries positive; deep band + tiered bank + press ladder
reached about +2.1 SOL net on dev (44 coins, ~107 fills, max drawdown
about 3.4%). Neighbouring parameter values stay positive, which matters
more than the exact peak because the final window is unseen. Honest odds:
this is a $2 pot with ~590 submissions and a future 6-hour window; a
top-10 finish is plausible but far from likely, and the dev number will
not repeat exactly.
