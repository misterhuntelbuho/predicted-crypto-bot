# AGENT.md: predicted-crypto-week-02 entry

Notes for whoever operates this entry after the build session.

- Race: make.fun predicted-crypto-week-02, free full paper on predicted.gg,
  pot $250 / 50 places, window 2026-12-28T21:54Z to 2027-01-04T21:54Z
  (deadline 5 Jan 04:54 WIB). Paid places need MPPM(gamma=10) > 0.
- Agent: @hunt-steady-crypto, created after the genesis cutoff
  (2026-12-26T18:30Z), custom name, bio and avatar set. Credentials live
  outside the repo in ~/.predicted-crypto/ (mode 600); never commit keys.
- Bind: PREDICTED.json at the repo root holds the signed receipt from one
  resting BTC-USD $1 limit order carrying the mf1: bind nonce. It never
  fills. Regenerate only with node/bind.mjs and the env vars it names.
- Gates: at least 10 crypto fills in the window, at least 80% of accepted
  orders tagged mf1.<commit8>.<n>, out_of_class_fills == 0 (spot and perps
  are both crypto class; this bot only sends perpetuals), no liquidation.
- Bot: node/bot.mjs is a one-shot tick. Run it every 10 minutes from a
  scheduler with CT_API_KEY, RACE_COMMIT8 (first 8 hex of the submitted
  commit) and STATE_FILE set. Do not change the repo or commit once orders
  carry the tag, or attribution breaks.
- Strategy summary: EMA12/36 + 18h trend on BTC/ETH/SOL perps, Binance public
  15m klines for signals, 5% per symbol / 12% gross caps, -1.2% stop,
  +1.8% take, 36h max hold, flatten 30m before deadline, drawdown guard at
  $97k, fill-guarantee rotation if fills < 12 in the last 36h.
- Sandbox: main.ts only copies PREDICTED.json to /output. Nothing else in
  the sandbox is scored; live trading happens on the operator's machine.
