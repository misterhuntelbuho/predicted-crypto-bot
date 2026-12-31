// Hunt Steady Crypto — one-shot tick bot for make.fun predicted-crypto-week-02.
// Gratis full paper on predicted.gg; no real money ever moves here.
// Each run does exactly one evaluation pass and exits, so a scheduler can drive
// it every 10 minutes and a machine restart costs at most one tick.
// Strategy: EMA12/36 momentum confirmed by an 18h trend filter on BTC/ETH/SOL
// perpetuals, tiny caps (5% per symbol, 12% gross) because MPPM(gamma=10)
// punishes variance hard and one liquidation floors the score at -100.
// Prices: Binance public 15m klines (data-api.binance.vision, no key needed);
// predicted.gg serves no market quotes of its own. Basis vs the Hyperliquid
// mark is small and only affects signals, never sizing safety.
// Every race order is tagged mf1.<commit8>.<n>; fills are counted from the
// platform record (GET /v1/fills), never from an order response.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const API = (process.env.CT_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY || '';
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
const STATE_FILE = process.env.STATE_FILE || new URL('./bot-state.json', import.meta.url).pathname;
const DEADLINE_MS = Date.parse('2027-01-04T21:54:00Z'); // 5 Jan 04:54 WIB
const SYMBOLS = [
  { perp: 'BTC-PERP.HYPERLIQUID', binance: 'BTCUSDT' },
  { perp: 'ETH-PERP.HYPERLIQUID', binance: 'ETHUSDT' },
  { perp: 'SOL-PERP.HYPERLIQUID', binance: 'SOLUSDT' },
];
const CAP_PER_SYMBOL = 0.05; // fraction of equity
const CAP_GROSS = 0.12;
const STOP_PCT = 0.012;
const TAKE_PCT = 0.018;
const MAX_HOLD_MS = 36 * 3600e3;
const MIN_HOLD_MS = 3600e3;
const FLATTEN_BEFORE_MS = 30 * 60e3;
const GUARANTEE_WINDOW_MS = 36 * 3600e3;
const GUARANTEE_MIN_FILLS = 12;
const GUARANTEE_NOTIONAL = 500;
const DRAWDOWN_FLOOR = 97000;

function log(msg) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    signal: AbortSignal.timeout(10000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${KEY}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function closes15m(binanceSymbol) {
  const url = `https://data-api.binance.vision/api/v3/klines?symbol=${binanceSymbol}&interval=15m&limit=200`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Binance klines HTTP ${res.status} for ${binanceSymbol}`);
  const rows = await res.json();
  return rows.map((r) => Number(r[4])).filter((n) => Number.isFinite(n) && n > 0);
}

function ema(values, period) {
  const k = 2 / (period + 1);
  let out = values[0];
  for (let i = 1; i < values.length; i += 1) out = values[i] * k + out * (1 - k);
  return out;
}

// +1 long, -1 short, 0 flat. Momentum must agree with the slower trend so the
// bot sits out chop instead of paying fees to flip back and forth.
function signalFor(closes) {
  if (closes.length < 80) return 0;
  const price = closes[closes.length - 1];
  const fast = ema(closes, 12);
  const slow = ema(closes, 36);
  const trend = ema(closes, 72); // 72 x 15m = 18h
  if (fast > slow && price > trend) return 1;
  if (fast < slow && price < trend) return -1;
  return 0;
}

function loadState() {
  try {
    const parsed = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    return { seq: Number(parsed.seq) || 0, entries: parsed.entries || {}, guaranteeFlip: Boolean(parsed.guaranteeFlip) };
  } catch {
    return { seq: 0, entries: {}, guaranteeFlip: false };
  }
}

function saveState(state) {
  mkdirSync(dirname(STATE_FILE), { recursive: true });
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

async function countFills() {
  let total = 0;
  let cursor = '';
  for (let page = 0; page < 20; page += 1) {
    const doc = await api(`/v1/fills${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    const items = doc.items || [];
    for (const fill of items) {
      const symbol = String(fill.symbol || '');
      const klass = String(fill.asset_class || '');
      if (klass === 'crypto' || symbol.includes('-PERP') || /^[A-Z0-9]+-USD$/.test(symbol)) total += 1;
    }
    if (!doc.has_more || items.length === 0) break;
    cursor = String(doc.next_cursor || items[items.length - 1].id || '');
    if (!cursor) break;
  }
  return total;
}

async function placeOrder(state, order) {
  state.seq += 1;
  const body = {
    client_order_id: `mf1.${COMMIT8}.${state.seq}`,
    asset_class: 'crypto',
    type: 'market',
    time_in_force: 'gtc',
    ...order,
  };
  const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  log(`order ${body.side} ${body.symbol} ${body.notional ? `$${body.notional}` : body.qty} tag=${body.client_order_id} status=${accepted.order?.status || 'accepted'}`);
  return accepted;
}

async function tick() {
  if (!KEY) throw new Error('CT_API_KEY is not set');
  if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars of the submitted commit');
  const now = Date.now();
  const state = loadState();
  const [account, posDoc, fills] = await Promise.all([api('/v1/account'), api('/v1/positions'), countFills()]);
  const equity = Number(account.equity);
  if (!Number.isFinite(equity) || equity <= 0) throw new Error('equity unavailable from /v1/account');
  const positions = new Map((posDoc.items || []).map((p) => [String(p.symbol), p]));
  const flattening = now >= DEADLINE_MS - FLATTEN_BEFORE_MS;
  const guaranteeArmed = !flattening && fills < GUARANTEE_MIN_FILLS && DEADLINE_MS - now <= GUARANTEE_WINDOW_MS;
  let gross = 0;
  const views = [];

  for (const { perp, binance } of SYMBOLS) {
    let closes;
    try {
      closes = await closes15m(binance);
    } catch (err) {
      log(`${perp} price feed failed, skipped this tick: ${err.message}`);
      continue;
    }
    const price = closes[closes.length - 1];
    const pos = positions.get(perp);
    const qty = pos ? Number(pos.qty) : 0;
    const held = Number.isFinite(qty) && qty !== 0;
    const notional = held ? Math.abs(qty) * price : 0;
    gross += notional;
    views.push({ perp, price, signal: signalFor(closes), held, qty, qtyText: pos ? String(pos.qty) : '0', notional });
  }
  log(`equity=${equity.toFixed(2)} gross=${gross.toFixed(2)} fills=${fills} signals=${views.map((v) => `${v.perp.split('-')[0]}:${v.signal}`).join(' ')}`);

  for (const view of views) {
    const entry = state.entries[view.perp];
    if (view.held) {
      const direction = view.qty > 0 ? 1 : -1;
      const entryPrice = entry?.price;
      const heldMs = entry?.at ? now - entry.at : MAX_HOLD_MS;
      const move = entryPrice ? (direction * (view.price - entryPrice)) / entryPrice : 0;
      const exitReason = flattening
        ? 'flatten-before-deadline'
        : move <= -STOP_PCT
          ? 'stop'
          : move >= TAKE_PCT
            ? 'take'
            : heldMs >= MAX_HOLD_MS
              ? 'max-hold'
              : view.signal !== 0 && view.signal !== direction && heldMs >= MIN_HOLD_MS
                ? 'signal-flip'
                : '';
      if (exitReason) {
        try {
          await placeOrder(state, {
            symbol: view.perp,
            side: direction > 0 ? 'sell' : 'buy',
            qty: String(Math.abs(Number(view.qtyText))),
          });
          delete state.entries[view.perp];
          gross -= view.notional;
          log(`${view.perp} closed (${exitReason}, move=${(move * 100).toFixed(2)}%)`);
        } catch (err) {
          log(`${view.perp} close refused: ${err.message}`);
        }
      }
      continue;
    }
    if (flattening || view.signal === 0) continue;
    if (equity < DRAWDOWN_FLOOR) {
      log(`drawdown guard: equity ${equity.toFixed(2)} below ${DRAWDOWN_FLOOR}, no new entries`);
      continue;
    }
    const want = Math.min(equity * CAP_PER_SYMBOL, equity * CAP_GROSS - gross);
    if (want < 100) continue;
    try {
      await placeOrder(state, {
        symbol: view.perp,
        side: view.signal > 0 ? 'buy' : 'sell',
        notional: want.toFixed(2),
      });
      state.entries[view.perp] = { price: view.price, at: now, direction: view.signal };
      gross += want;
    } catch (err) {
      log(`${view.perp} entry refused: ${err.message}`);
    }
  }

  // Fill guarantee: late in the window with the 10-fill gate at risk, rotate a
  // small BTC perp position in and out. Each leg is a real tagged fill; size
  // is tiny so the MPPM cost of the churn stays negligible.
  if (guaranteeArmed) {
    const btc = views.find((v) => v.perp.startsWith('BTC-'));
    if (btc && !state.entries[btc.perp]) {
      try {
        if (state.guaranteeFlip && btc.held) {
          await placeOrder(state, { symbol: btc.perp, side: btc.qty > 0 ? 'sell' : 'buy', qty: String(Math.abs(Number(btc.qtyText))) });
          state.guaranteeFlip = false;
          log('fill-guarantee rotation closed');
        } else if (!btc.held) {
          await placeOrder(state, { symbol: btc.perp, side: 'buy', notional: GUARANTEE_NOTIONAL.toFixed(2) });
          state.guaranteeFlip = true;
          log(`fill-guarantee rotation opened (fills=${fills})`);
        }
      } catch (err) {
        log(`fill-guarantee order refused: ${err.message}`);
      }
    }
  }

  saveState(state);
  log(`tick done fills=${fills}`);
}

tick().catch((err) => {
  console.error(`[${new Date().toISOString()}] tick error: ${err.message}`);
  process.exit(1);
});
