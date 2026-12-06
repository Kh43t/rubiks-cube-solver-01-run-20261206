# Rubik's Cube Solver — make.fun, 6 December 2026

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Kh43t/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/Kh43t/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

[Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A fast, deterministic Rubik's Cube solver for the
`rubiks-cube-solver-01-run-20261206` competition: one program answers ten
scrambled 3x3x3 cubes per run, in the half-turn metric, inside a single
60-second wall budget.

## Approach

* A cubie model (corners + edges, permutation and orientation) parses the
  54-letter Kociemba facelet string of each cube.
* Kociemba two-phase search over coordinates, with pruning tables generated
  at run time by breadth-first search — nothing is read from disk and no
  wall clock is consulted, so two runs write byte-identical answers.
* Phase 1 drives the cube into the subgroup G1 (oriented pieces, slice
  edges home) using joint pruning tables; phase 2 finishes inside G1 with
  an optimal coordinate search. The search enumerates many phase-1
  solutions across several orientations (and the inverse cube), ranks the
  resulting G1 cubes, and keeps the shortest total.
* On top of that, a bounded optimal IDA\* search with pattern-database
  heuristics tries to beat the two-phase result wherever the node budget
  allows; the two-phase answer is always kept as a safe fallback.
* All search is budgeted by nodes visited, never by time, so the program is
  deterministic under the grader's limits (1 CPU, 512 MB, 60 s, no network).

## Layout

* `main.ts` — entry point: reads `/input/<id>/cube.txt`, writes
  `/output/<id>/solution.txt` for `i001`–`i010`.
* `model.ts` — cubie model, facelet parsing, whole-cube rotations, moves.
* `coords.ts` — coordinates, move tables and pruning tables (all built at
  run time).
* `solver.ts` — two-phase search, optimal IDA\* search, budget handling.

## Licence

MIT — see `LICENSE`.
