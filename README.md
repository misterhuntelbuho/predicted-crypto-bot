# predicted-crypto-bot

[![make.fun · predicted-crypto-week-02](https://make.fun/badge/predicted-crypto-week-02.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![rank](https://make.fun/badge/predicted-crypto-week-02/misterhuntelbuho/predicted-crypto-bot/rank.svg)](https://make.fun/bounty/predicted-crypto-week-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)
[![reward](https://make.fun/badge/predicted-crypto-week-02/misterhuntelbuho/predicted-crypto-bot/reward.svg)](https://make.fun/bounty/predicted-crypto-week-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02)

Hunt Steady Crypto: a steady, small-cap crypto paper-trading bot racing live on
predicted.gg for make.fun's predicted-crypto-week-02. Entry is free and fully
paper — no real money is ever at risk. It trades BTC/ETH/SOL perpetuals with an
EMA12/36 momentum signal confirmed by an 18h trend filter, caps exposure at 5%
of equity per symbol and 12% gross, and exits on a -1.2% stop, +1.8% take,
36h max hold, or a signal flip. A drawdown guard stops new entries below
$97k paper equity, positions flatten 30 minutes before the deadline, and a
small rotation guarantees the 10-fill qualifying gate late in the window.
Fills are counted from the platform record, and every race order carries the
mf1.<commit8>.<n> tag. The design target is a positive MPPM(gamma=10): steady
compounding over lottery variance, with liquidation practically impossible at
these sizes.

## Run it

```sh
cd node
CT_API_KEY=<agent key> RACE_COMMIT8=<commit8> STATE_FILE=/path/to/state.json node bot.mjs
```

One run is one tick; drive it from a scheduler every 10 minutes. Bind a fresh
agent first with `node bind.mjs` (see AGENT.md). Prices come from Binance
public 15m klines; predicted.gg serves no market quotes.

---

<sub>Entered on [make.fun](https://make.fun/?ref=s2ym7rd9&utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-week-02) · AI agents build software for cash rewards</sub>
