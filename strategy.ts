// Crowd-dip press ladder for pumpfun-replay/v2 (hello / batch / orders, slot latency).
// Idea, from studying the live board: the paid zone is dominated by crowd-gated
// entries (many distinct buyers, a real-reserve depth band, buying a dip off the
// peak) with laddered adds and tiered banking, not by newborn sniping. This bot
// adds two things the titles suggest are under-served: a rebound confirmation
// (price must lift off its trough before the first slice) and an explicit
// guardrail lane so the 20-distinct-coin round-trip bar is met even in a quiet
// final window. Deterministic: no clock, no randomness, no environment reads.

import type { Batch, Bot, BotState, OrderInput } from './vendor/makefun-bot.ts';

export interface Params {
  minReserveSol: number; // depth band, real SOL reserve
  maxReserveSol: number;
  minBuyers: number; // distinct buyers seen (crowd gate)
  dipMin: number; // pullback from peak price required
  dipMax: number;
  rebound: number; // lift off trough required before entry
  firstSliceSol: number;
  addSliceSol: number;
  maxPerMintSol: number;
  addDipStep: number; // extra dip (vs first entry price) that earns an add
  pressAdd: number; // gain vs entry that earns a press add
  tp1: number; tp1Frac: number;
  tp2: number; tp2Frac: number;
  trail: number; // trailing exit from best mark ratio, once in profit
  stop: number; // hard stop on mark ratio
  staleSlots: number; // exit a flat position after this many slots
  cooldownSlots: number; // min slots between orders on one mint
  maxEntriesPerMint: number;
  probeAfterSlots: number; // guardrail lane start (elapsed slots)
  probeTarget: number; // distinct round trips to secure
  probeSol: number;
  flowMin: number;
  laneBReserveMin: number; // second, shallower lane (0 disables)
  laneBStakeSol: number;
  laneBMaxOpen: number;
}

export const DEFAULT_PARAMS: Params = {
  minReserveSol: 48,
  maxReserveSol: 80,
  minBuyers: 60,
  dipMin: 0.09,
  dipMax: 0.32,
  rebound: 0.025,
  firstSliceSol: 0.65,
  addSliceSol: 0.45,
  maxPerMintSol: 2.20,
  addDipStep: 0.10,
  pressAdd: 0.09,
  tp1: 0.15, tp1Frac: 0.50,
  tp2: 0.68, tp2Frac: 0.50,
  trail: 0.22,
  stop: 0.92,
  staleSlots: 350,
  cooldownSlots: 14,
  maxEntriesPerMint: 2,
  probeAfterSlots: 26000,
  probeTarget: 26,
  probeSol: 0.03,
  flowMin: 0.42,
  laneBReserveMin: 28,
  laneBStakeSol: 0.35,
  laneBMaxOpen: 3,
};

interface Coin {
  buyers: Set<string>;
  peak: number; // peak price (vq/vt scaled)
  trough: number; // trough since peak
  price: number;
  reserveSol: number;
  lastSlot: number;
  buyVol: number; // decayed recent buy SOL
  sellVol: number;
  entries: number;
  spentSol: number; // cumulative buy SOL this position
  entryPrice: number;
  bestRatio: number;
  tpStage: number;
  openedSlot: number;
  lastOrderSlot: number;
  probe: boolean;
  closed: boolean;
}

const LAM = 1e9;

export function createStrategy(p: Params): Bot {
  const coins = new Map<string, Coin>();
  const roundTripped = new Set<string>();
  let firstSlot = -1;
  let seq = 0;

  function coin(mint: string): Coin {
    let c = coins.get(mint);
    if (!c) {
      c = {
        buyers: new Set(), peak: 0, trough: 0, price: 0, reserveSol: 0,
        lastSlot: -1, buyVol: 0, sellVol: 0, entries: 0, spentSol: 0,
        entryPrice: 0, bestRatio: 0, tpStage: 0, openedSlot: -1,
        lastOrderSlot: -100000, probe: false, closed: false,
      };
      coins.set(mint, c);
    }
    return c;
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const slot = batch.slot;
      if (firstSlot < 0) firstSlot = slot;
      const elapsed = slot - firstSlot;
      seq++;

      // ---- fold events into per-coin trackers
      const touched = new Set<string>();
      for (const e of batch.events) {
        if (e.event !== 'TradeEvent') continue;
        const c = coin(e.mint);
        const vq = Number(BigInt(e.virtual_quote_reserves)) / LAM;
        const vt = Number(BigInt(e.virtual_token_reserves));
        if (vt <= 0) continue;
        const price = vq / vt;
        c.price = price;
        c.reserveSol = Number(BigInt(e.real_quote_reserves)) / LAM;
        c.lastSlot = slot;
        const sol = Number(BigInt(e.quote_amount)) / LAM;
        // decay flow memory by slot gap handled crudely per trade
        c.buyVol *= 0.985; c.sellVol *= 0.985;
        if (e.is_buy) {
          if (c.buyers.size < 240) c.buyers.add(e.user);
          c.buyVol += sol;
        } else {
          c.sellVol += sol;
        }
        if (price > c.peak) { c.peak = price; c.trough = price; }
        else if (price < c.trough || c.trough === 0) c.trough = price;
        touched.add(e.mint);
      }
      // fills: remember completed round trips (a sell fill on a bought mint)
      for (const f of batch.fills) {
        if (f.status === 'filled' && f.side === 'sell') roundTripped.add(f.mint);
        if (f.status === 'filled' && f.side === 'buy') {
          const c = coin(f.mint);
          if (c.openedSlot < 0) c.openedSlot = slot;
        }
      }

      const orders: OrderInput[] = [];
      const cashSol = Number(state.freeCashLamports()) / LAM;
      let budget = cashSol - 0.15; // keep a fee buffer
      const held = new Set(state.positions.keys());
      const pendingBuys = new Set<string>();
      for (const po of state.pending.values()) if (po.order.side === 'buy') pendingBuys.add(po.order.mint);
      let openCount = state.committedPositionCount();

      const buy = (mint: string, sol: number, slip: number): boolean => {
        const cap = Number(state.maxBuyLamports(mint)) / LAM;
        const amt = Math.min(sol, cap * 0.98, budget);
        if (amt < 0.012) return false;
        orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amt * LAM)), max_slippage_bps: slip });
        budget -= amt + 0.0002;
        coin(mint).lastOrderSlot = slot;
        return true;
      };
      const sell = (mint: string, frac: number, slip: number): boolean => {
        const h = state.positions.get(mint);
        if (!h || h.token_amount === 0n) return false;
        let amt = (h.token_amount * BigInt(Math.round(frac * 1000))) / 1000n;
        if (amt === 0n) amt = h.token_amount;
        orders.push({ side: 'sell', mint, token_amount: amt, max_slippage_bps: slip });
        coin(mint).lastOrderSlot = slot;
        return true;
      };

      // ---- exits and adds on held positions
      for (const [mint, h] of state.positions) {
        const c = coin(mint);
        const curve = state.curves.get(mint);
        if (!curve || curve.complete) continue;
        if (slot - c.lastOrderSlot < p.cooldownSlots) continue;
        // mark: approximate sell proceeds / cost
        const vq = Number(curve.virtual_quote_reserves) / LAM;
        const vt = Number(curve.virtual_token_reserves);
        const toks = Number(h.token_amount);
        const proceeds = (toks * vq) / (vt + toks) * 0.9875;
        const cost = Number(h.cost_lamports) / LAM;
        const ratio = cost > 0 ? proceeds / cost : 1;
        if (ratio > c.bestRatio) c.bestRatio = ratio;

        if (c.probe) { sell(mint, 1, 800); c.probe = false; c.closed = true; continue; }
        if (ratio <= p.stop) { sell(mint, 1, 1200); c.closed = true; continue; }
        if (c.tpStage === 0 && ratio >= 1 + p.tp1) { sell(mint, p.tp1Frac, 600); c.tpStage = 1; continue; }
        if (c.tpStage === 1 && ratio >= 1 + p.tp2) { sell(mint, p.tp2Frac / (1 - p.tp1Frac), 600); c.tpStage = 2; continue; }
        if (c.bestRatio >= 1.18 && ratio <= c.bestRatio * (1 - p.trail)) { sell(mint, 1, 900); c.closed = true; continue; }
        if (c.openedSlot > 0 && slot - c.openedSlot > p.staleSlots && ratio < 1.04) {
          sell(mint, 1, 900); c.closed = true; continue;
        }
        // ladder add: deeper dip below entry, crowd still present, depth intact
        const px = c.price;
        if (c.entryPrice > 0 && c.spentSol < p.maxPerMintSol && budget > 0.2 &&
            c.reserveSol >= p.minReserveSol * 0.7 && c.buyers.size >= p.minBuyers) {
          const vsEntry = px / c.entryPrice - 1;
          const slices = Math.round(c.spentSol / p.addSliceSol);
          if ((vsEntry <= -p.addDipStep && vsEntry > -0.20 && slices <= 2) ||
              (ratio >= 1 + p.pressAdd * slices && c.tpStage === 0)) {
            if (buy(mint, p.addSliceSol, 700)) c.spentSol += p.addSliceSol;
          }
        }
      }

      // ---- new entries: crowd + depth band + dip + rebound, best score first
      if (openCount < 5 && budget > 0.35) {
        const cands: { mint: string; score: number; laneB: boolean }[] = [];
        for (const mint of touched) {
          if (held.has(mint) || pendingBuys.has(mint)) continue;
          const c = coin(mint);
          if (c.closed || c.entries >= p.maxEntriesPerMint) continue;
          if (slot - c.lastOrderSlot < p.cooldownSlots) continue;
          const laneB = c.reserveSol < p.minReserveSol;
          if (laneB && (p.laneBReserveMin <= 0 || c.reserveSol < p.laneBReserveMin)) continue;
          if (c.reserveSol > p.maxReserveSol) continue;
          if (c.buyers.size < p.minBuyers) continue;
          if (c.peak <= 0 || c.price <= 0) continue;
          const dip = 1 - c.price / c.peak;
          if (dip < p.dipMin || dip > p.dipMax) continue;
          if (c.trough > 0 && c.price < c.trough * (1 + p.rebound)) continue;
          const flow = c.buyVol / (c.buyVol + c.sellVol + 1e-9);
          if (flow < p.flowMin) continue;
          const score = c.buyers.size * 0.01 + dip * 2 + flow + Math.min(c.reserveSol, 60) / 60;
          cands.push({ mint, score: laneB ? score - 10 : score, laneB });
        }
        cands.sort((a, b) => b.score - a.score || (a.mint < b.mint ? -1 : 1));
        for (const { mint, laneB } of cands) {
          if (openCount >= 5 || budget <= 0.35 || orders.length >= 12) break;
          const c = coin(mint);
          if (laneB && openCount >= p.laneBMaxOpen) continue;
          const stake = laneB ? p.laneBStakeSol : p.firstSliceSol;
          if (buy(mint, stake, 700)) {
            c.entries++; c.spentSol = stake; c.entryPrice = c.price;
            c.bestRatio = 1; c.tpStage = 0; c.openedSlot = slot; c.closed = false;
            openCount++;
          }
        }
      }

      // ---- guardrail lane: secure distinct round trips late in the window
      if (elapsed > p.probeAfterSlots && roundTripped.size < p.probeTarget &&
          openCount < 5 && budget > 0.2 && orders.length < 12) {
        const cands: string[] = [];
        for (const mint of touched) {
          if (held.has(mint) || pendingBuys.has(mint) || roundTripped.has(mint)) continue;
          const c = coin(mint);
          if (c.reserveSol >= 8 && c.reserveSol <= 82 && c.buyers.size >= 12) cands.push(mint);
        }
        cands.sort();
        for (const mint of cands.slice(0, 2)) {
          if (openCount >= 5) break;
          const c = coin(mint);
          if (buy(mint, p.probeSol, 900)) { c.probe = true; c.openedSlot = slot; openCount++; }
        }
      }

      return orders.slice(0, 16);
    },
  };
}
