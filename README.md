# Pump.fun 6H Paper Bot — early-scalp entry

[![make.fun bounty](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/g3220415394-ship-it/pumpfun-paper-bot/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/g3220415394-ship-it/pumpfun-paper-bot/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)

A deterministic paper-trading bot for the make.fun **Pump.fun 6H Paper Bot Sprint**: [enter on make.fun](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8).

It trades 10 SOL of paper money on the pump.fun bonding-curve replay. Instead of chasing confirmed breakouts (the v1 build, which the dev window punished), it scalps the opening tape of new curves: a small fixed stake only in launches with several distinct outside buyers, little early selling, a creator who has not sold, and a price that is not already vertical — and it is out within a few dozen slots on a take-profit, a stop, the creator leaving, or the clock. One entry per coin across many coins keeps drawdown small and stacks up the round trips the guardrails ask for.

Entry point: `main.ts` (Node 22, standard library only, no model calls, fully deterministic — the two grading executions agree byte for byte). The replay SDK shim in `vendor/` is the kit's own `makefun-bot.ts`, vendored byte for byte.
