// Early-scalp strategy for the pump.fun 6h paper replay (v2).
//
// The v1 momentum build bought confirmed breakouts and lost: by the time
// a window of trades confirms a burst on a bonding curve, the burst is
// usually over, and the fees on hundreds of round trips did the rest.
// This build trades the other end of a coin's life. Most new curves get
// one early burst of outside buying in their first seconds; we take a
// small stake only in launches whose opening tape is clean (several
// distinct outside buyers, little selling, the creator not yet out, the
// price not already vertical), and we are gone within a few dozen slots:
// take-profit, stop, creator exit, or the clock, whichever comes first.
// One entry per coin, small stakes, many coins: the guardrail's twenty
// round trips come from breadth, and no single rug can matter.

import { LAMPORTS_PER_SOL } from './vendor/makefun-bot.ts';
import type { Batch, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export const PARAMS = {
  /** Oldest age (slots since create) at which a first buy may be decided. */
  maxAgeSlots: 30,
  /** Distinct non-creator buyers that must appear before entry. */
  minBuyers: 3,
  /** Most distinct buyers before entry: a crowded launch is a bundle. */
  maxBuyers: 12,
  /** Trades that must be seen before entry. */
  minTrades: 4,
  /** Sold / bought SOL on the opening tape, at most (percent). */
  maxSellRatioPct: 35,
  /** Real SOL reserve window at decision time. */
  minRealReserveLamports: LAMPORTS_PER_SOL / 5n, // 0.2 SOL
  maxRealReserveLamports: 15n * LAMPORTS_PER_SOL,
  /** Price over the create price at entry, at most (percent). */
  maxRunupPct: 60,
  /** Fixed stake per coin. */
  stakeLamports: (LAMPORTS_PER_SOL * 3n) / 100n, // 0.03 SOL
  /** Minimum size cap for a buy to be worth its tx fee. */
  minCapLamports: LAMPORTS_PER_SOL / 100n, // 0.01 SOL
  /** Cash that is never spent. */
  cashReserveLamports: LAMPORTS_PER_SOL / 2n,
  takeProfitPct: 20,
  stopLossPct: 12,
  /** Exit after this many slots in the position. */
  maxHoldSlots: 25,
  buySlippageBps: 2000,
  sellSlippageBps: 3000,
};

interface MintTrack {
  creator: Pubkey | null;
  buyers: Set<Pubkey>;
  buySol: bigint;
  sellSol: bigint;
  trades: number;
  devSold: boolean;
  decided: boolean;
  openSinceSlot: number | null;
  createPriceScaled: bigint;
}

const tracks = new Map<Pubkey, MintTrack>();

function track(mint: Pubkey): MintTrack {
  let t = tracks.get(mint);
  if (t === undefined) {
    t = {
      creator: null,
      buyers: new Set(),
      buySol: 0n,
      sellSol: 0n,
      trades: 0,
      devSold: false,
      decided: false,
      openSinceSlot: null,
      createPriceScaled: 0n,
    };
    tracks.set(mint, t);
  }
  return t;
}

function priceScaledOf(virtualQuote: bigint, virtualToken: bigint): bigint {
  if (virtualToken <= 0n) return 0n;
  return (virtualQuote * 1_000_000_000_000_000_000n) / virtualToken;
}

function valueOf(state: BotState, mint: Pubkey, tokens: bigint): bigint {
  const c = state.curves.get(mint);
  if (c === undefined || c.virtual_token_reserves <= 0n) return 0n;
  return (tokens * c.virtual_quote_reserves) / c.virtual_token_reserves;
}

function hasPending(state: BotState, mint: Pubkey, side: 'buy' | 'sell'): boolean {
  for (const p of state.pending.values()) {
    if (p.order.mint === mint && p.order.side === side) return true;
  }
  return false;
}

export function onBatch(state: BotState, batch: Batch): OrderInput[] {
  const caps = state.hello.caps;
  const orders: OrderInput[] = [];
  const slot = batch.slot;

  // 1. Fold this batch's events into the opening-tape records.
  for (const e of batch.events) {
    if (e.event === 'CreateEvent') {
      const t = track(e.mint);
      t.creator = e.creator;
      t.createPriceScaled = priceScaledOf(BigInt(e.virtual_sol_reserves), BigInt(e.virtual_token_reserves));
    } else if (e.event === 'TradeEvent') {
      const t = track(e.mint);
      t.trades += 1;
      if (e.is_buy) {
        t.buySol += BigInt(e.sol_amount);
        if (t.creator === null || e.user !== t.creator) t.buyers.add(e.user);
      } else {
        t.sellSol += BigInt(e.sol_amount);
        if (t.creator !== null && e.user === t.creator) t.devSold = true;
      }
    }
  }

  // 2. Exits: profit, stop, creator leaving, curve done, or time.
  for (const [mint, pos] of state.positions) {
    const t = track(mint);
    if (t.openSinceSlot === null) t.openSinceSlot = slot;
    if (hasPending(state, mint, 'sell')) continue;
    const curve = state.curves.get(mint);
    const value = valueOf(state, mint, pos.token_amount);
    const cost = pos.cost_lamports;
    let exit = false;
    if (curve !== undefined && curve.complete) exit = true;
    else if (t.devSold) exit = true;
    else if (cost > 0n && value * 100n >= cost * BigInt(100 + PARAMS.takeProfitPct)) exit = true;
    else if (cost > 0n && value * 100n <= cost * BigInt(100 - PARAMS.stopLossPct)) exit = true;
    else if (slot - t.openSinceSlot >= PARAMS.maxHoldSlots) exit = true;
    if (exit) {
      orders.push({
        side: 'sell',
        mint,
        token_amount: pos.token_amount,
        max_slippage_bps: PARAMS.sellSlippageBps,
      });
      t.openSinceSlot = null;
      if (orders.length >= caps.max_orders_per_batch) return orders;
    }
  }

  // 3. Entries: clean opening tapes only, decided once per coin.
  let committed = state.committedPositionCount();
  for (const [mint, curve] of state.curves) {
    if (orders.length >= caps.max_orders_per_batch) break;
    if (committed >= caps.max_open_positions) break;
    if (state.positions.has(mint) || hasPending(state, mint, 'buy')) continue;
    const t = track(mint);
    if (t.decided) continue;
    if (curve.complete || curve.created_slot === null) {
      t.decided = true;
      continue;
    }
    if (slot - curve.created_slot > PARAMS.maxAgeSlots) {
      t.decided = true;
      continue;
    }
    // Wait for the tape to be readable; decide on the first batch it is.
    if (t.trades < PARAMS.minTrades || t.buyers.size < PARAMS.minBuyers) continue;
    t.decided = true;
    if (t.buyers.size > PARAMS.maxBuyers) continue;
    if (t.devSold) continue;
    if (t.buySol <= 0n) continue;
    if (t.sellSol * 100n > t.buySol * BigInt(PARAMS.maxSellRatioPct)) continue;
    if (curve.real_quote_reserves < PARAMS.minRealReserveLamports) continue;
    if (curve.real_quote_reserves > PARAMS.maxRealReserveLamports) continue;
    const nowPrice = priceScaledOf(curve.virtual_quote_reserves, curve.virtual_token_reserves);
    if (t.createPriceScaled > 0n && nowPrice * 100n > t.createPriceScaled * BigInt(100 + PARAMS.maxRunupPct)) continue;
    const cap = state.maxBuyLamports(mint);
    if (cap < PARAMS.minCapLamports) continue;
    const stake = cap < PARAMS.stakeLamports ? cap : PARAMS.stakeLamports;
    const free = state.freeCashLamports() - reservedBy(orders, state);
    if (free - stake - state.txFeeLamports() < PARAMS.cashReserveLamports) continue;
    orders.push({
      side: 'buy',
      mint,
      quote_lamports: stake,
      max_slippage_bps: PARAMS.buySlippageBps,
    });
    committed += 1;
  }
  return orders;
}

/** Cash the orders already in this reply will take if they fill. */
function reservedBy(orders: readonly OrderInput[], state: BotState): bigint {
  let sum = 0n;
  const tx = state.txFeeLamports();
  for (const o of orders) {
    sum += tx;
    if (o.side === 'buy') sum += BigInt(o.quote_lamports as bigint);
  }
  return sum;
}
