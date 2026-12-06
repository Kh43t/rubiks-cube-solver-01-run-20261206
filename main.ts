// Entry point: read every cube under the input directory, solve it, and
// write its solution under the output directory.
//
// Usage (as the grader runs it): node /bot/main.ts, with /input and
// /output. For local runs the directories can be overridden:
//   MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The whole set shares one node budget (never the wall clock), so two
// runs write byte-identical answers. Table building happens once, up
// front; the search then spends the budget cube by cube, with whatever a
// cube does not use rolling over to the next.

import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CubeState, moveName } from './model.ts';
import { buildAllTables } from './coords.ts';
import { Budget, TwoPhase } from './solver.ts';

// Total search nodes for the whole set. The table build is separate and
// fixed-size; the search is what this budgets.
const TOTAL_NODES = 45000000;
// Stop hunting a cube once its solution is this short: further search
// rarely pays for the nodes it costs.
const TARGET_LEN = 17;

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function instanceIds() {
  const ids = [];
  for (const name of readdirSync(INPUT_DIR).sort()) {
    try {
      if (statSync(join(INPUT_DIR, name)).isDirectory()) ids.push(name);
    } catch {
      // Not a directory (or unreadable): not an instance.
    }
  }
  return ids;
}

function main() {
  const tables = buildAllTables();
  const budget = new Budget(TOTAL_NODES);
  const solver = new TwoPhase(tables, budget);
  const ids = instanceIds();
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
    const cube = CubeState.fromFacelets(text);
    if (cube === null) {
      mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
      writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), '\n');
      continue;
    }
    // This cube's share of what is left, with rollover to later cubes.
    const share = Math.floor(budget.remaining() / (ids.length - i));
    const end = Math.min(budget.limit, budget.used + Math.max(share, 100000));
    let moves = solver.solveCube(cube, end, TARGET_LEN);
    if (moves === null) {
      // Last resort: spend what is left on the same cube once more.
      moves = solver.solveCube(cube, budget.limit, TARGET_LEN);
    }
    const line = moves === null ? '' : moves.map(moveName).join(' ');
    mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
    writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), line + '\n');
    process.stderr.write(`${id}: ${moves === null ? 'UNSOLVED' : moves.length + ' moves'} (nodes ${budget.used})\n`);
  }
  process.stderr.write(`done: ${budget.used} nodes used of ${TOTAL_NODES}\n`);
}

main();
