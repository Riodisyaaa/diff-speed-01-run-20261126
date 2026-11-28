# Diff two texts faster

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Riodisyaaa/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Riodisyaaa/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: [make.fun bounty](https://make.fun/bounty/diff-speed-01-run-20261126).

`solve.js` returns, for every case input `{ old, new }`, exactly the patch
makefun-diff 1.0.0 returns — same lines, same Myers search (deletion wins
every tie, no edge-diagonal pruning, every snake followed to its end), same
hunks and `%` rules — computed faster: lines are interned to small integers
with one shared `Map` per case, the common prefix/suffix is trimmed, and the
search runs over `Int32Array`s (furthest-x per diagonal, full V trace kept
for an exact backtrack), with no allocation-heavy path objects.

`main.ts` is the program the harness runs: it reads every case from
`/input/cases.json`, answers each with `run`, and writes
`/output/answers.json`.

No dependencies. Node 22+.
