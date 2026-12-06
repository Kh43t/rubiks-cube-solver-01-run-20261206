// Two-phase solver plus the driver that hunts for short solutions.
//
// The search works in Kociemba's two phases. Phase 1 drives a cube into
// the subgroup G1 (oriented corners and edges, middle-slice edges in the
// middle layer) with any of the 18 moves; phase 2 solves inside G1 with
// only U/D quarter turns and half turns of R, L, F and B. Both phases are
// depth-first searches over coordinates, guided by the pruning tables
// (exact distances over coordinate pairs) and budgeted by nodes visited,
// never by the clock, so two runs write identical answers.
//
// Phase 1 enumerates G1 cubes (streamed, one at a time) while carrying
// the cubie state along in per-depth scratch buffers, so each leaf hands
// the caller its corner/edge permutations for free. Phase-2 candidates
// are ranked by the SUM of the two pair tables — a better predictor of
// the true phase-2 distance than their maximum — and each gets a short,
// node-capped phase-2 search that only accepts a strictly shorter total.
//
// The driver tries six orientations (each face as U in turn) and, for
// each, the cube and its inverse: the inverse often yields a different,
// sometimes shorter, total, and inverting the solution back is free.
// Every candidate total is verified by replaying it on the cube before
// it can become the best answer.

import {
  CubeState, VIEWS, rotateCube, unrotateMoves, simplify, invertMove,
} from './model.ts';
import {
  twistOf, flipOf, sliceOf, cpOf, epOf, spOf, G1_MOVES,
} from './coords.ts';

const OPPOSITE = (f) => f ^ 3;
const MAX_DEPTH = 16;

export class Budget {
  used = 0;
  limit = 0;
  constructor(limit) { this.limit = limit; }
  get exhausted() { return this.used >= this.limit; }
  remaining() { return this.limit - this.used; }
}

// Reverse a move list and invert every move: the group inverse, as moves.
export function reverseInvert(moves) {
  const out = new Array(moves.length);
  for (let i = 0; i < moves.length; i++) out[i] = invertMove(moves[moves.length - 1 - i]);
  return out;
}

export class TwoPhase {
  T;
  budget;
  stopped = false;
  nodesP1 = 0;
  nodesP2 = 0;

  // Phase-1 DFS scratch: the current path (one move per depth).
  p1Path = new Array(MAX_DEPTH + 1).fill(0);

  // Phase-2 DFS scratch, one slot per depth.
  p2Path = new Array(MAX_DEPTH + 1).fill(0);
  p2OrdCp = [];
  p2OrdEp = [];
  p2OrdSp = [];
  p2OrdH = [];
  p2OrdMoves = [];

  // Enumeration / phase-2 call state (single-threaded, one call at a time).
  leaves = 0;
  leafCap = 0;
  leafEnd = 0;
  leafFn = null;
  leafCube = null;
  p2End = 0;
  p2Stopped = false;
  p2Found = null;

  constructor(T, budget) {
    this.T = T;
    this.budget = budget;
    for (let d = 0; d <= MAX_DEPTH; d++) {
      // Int32 throughout: corner/edge permutation coordinates reach 40319,
      // which overflows a signed 16-bit slot (that bug once made phase 2
      // return paths that do not solve their cube).
      this.p2OrdCp.push(new Int32Array(10));
      this.p2OrdEp.push(new Int32Array(10));
      this.p2OrdSp.push(new Int32Array(10));
      this.p2OrdH.push(new Int32Array(10));
      this.p2OrdMoves.push(new Int32Array(10));
    }
  }

  h1(tw, fl, sl) {
    const T = this.T;
    let h = T.p1TF[tw * 2048 + fl];
    const a = T.p1TS[tw * 495 + sl];
    if (a > h) h = a;
    const b = T.p1FS[fl * 495 + sl];
    if (b > h) h = b;
    return h;
  }

  // Phase-2 lower bound (the maximum of the two pair tables).
  h2(cp, ep, sp) {
    const T = this.T;
    const a = T.p2CS[cp * 24 + sp];
    const b = T.p2ES[ep * 24 + sp];
    return a > b ? a : b;
  }

  // Phase-2 ranking score: the sum of the two pair tables. It can exceed
  // the true distance, so it is only a ranking, never a pruning bound —
  // but it separates promising G1 cubes from hopeless ones far better
  // than the maximum does.
  h2sum(cp, ep, sp) {
    return this.T.p2CS[cp * 24 + sp] + this.T.p2ES[ep * 24 + sp];
  }

  // --- Phase 1 ---------------------------------------------------------
  // Enumerate phase-1 solutions of length exactly `depth`, calling
  // `onLeaf(cp, ep, sp, len, path)` for every G1 cube reached — `path` is
  // a fresh copy of the phase-1 moves that reach it — until `maxSols`
  // leaves have been reported, the node cap `end` is hit, or the callback
  // returns false. Returns the number of leaves reported.
  //
  // The search carries only the three phase-1 coordinates (twist, flip,
  // slice): the cubie state of a leaf is rebuilt from the starting cube
  // and the path, which is far cheaper than maintaining it at every node
  // (leaves are a small fraction of the nodes visited). Children are tried
  // in fixed move order: sorting them by heuristic at every node costs
  // more than it saves when enumerating thousands of leaves.
  enumeratePhase1(cube, depth, maxSols, end, onLeaf) {
    const tw = twistOf(cube.co);
    const fl = flipOf(cube.eo);
    const sl = sliceOf(cube.ep);
    this.leaves = 0;
    this.leafCap = maxSols;
    this.leafEnd = end;
    this.leafFn = onLeaf;
    this.leafCube = cube;
    this.stopped = false;
    this.dfs1(tw, fl, sl, 0, depth, -1);
    return this.leaves;
  }

  dfs1(tw, fl, sl, depth, limit, prevFace) {
    if (this.stopped || this.budget.used >= this.leafEnd) { this.stopped = true; return; }
    if (this.leaves >= this.leafCap) return;
    this.budget.used++;
    this.nodesP1++;
    const h = this.h1(tw, fl, sl);
    if (h === 0) {
      // A G1 cube: rebuild it from the starting cube and the path, then
      // read its permutations.
      const g = this.leafCube.clone().apply(this.p1Path.slice(0, depth));
      const cp = cpOf(g.cp);
      const ep = epOf(g.ep);
      const sp = spOf(g.ep);
      this.leaves++;
      if (this.leafFn(cp, ep, sp, depth, this.p1Path.slice(0, depth)) === false) this.stopped = true;
      return;
    }
    if (depth + h > limit) return;
    const T = this.T;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (face === OPPOSITE(prevFace) && face < prevFace) continue;
      this.p1Path[depth] = m;
      this.dfs1(
        T.twist18[tw * 18 + m],
        T.flip18[fl * 18 + m],
        T.slice18[sl * 18 + m],
        depth + 1, limit, face,
      );
      if (this.stopped || this.leaves >= this.leafCap) return;
    }
  }

  // --- Phase 2 ---------------------------------------------------------
  // The SHORTEST solution of length at most `limit` taking a G1 cube to
  // solved, or null. Iterative deepening from the heuristic: the first
  // depth that yields a solution is the optimal phase-2 distance, so the
  // total it returns is the best this G1 cube can do. A single
  // depth-first search would return the first solution it stumbles on,
  // which is typically far longer than optimal (the pair tables
  // underestimate the true distance by several moves, so the greedy order
  // misleads it). The whole call is node-capped at `end`: a candidate
  // whose optimal phase 2 is expensive to prove is skipped, not chased.
  phase2(cp0, ep0, sp0, limit, end) {
    this.p2End = end;
    const startH = this.h2(cp0, ep0, sp0);
    for (let depth = startH; depth <= limit; depth++) {
      this.p2Stopped = false;
      this.p2Found = null;
      this.dfs2(cp0, ep0, sp0, 0, depth, -1);
      if (this.p2Found !== null) return this.p2Found;
      if (this.budget.used >= end) return null;
    }
    return null;
  }

  dfs2(cp, ep, sp, depth, limit, prevFace) {
    if (this.p2Stopped || this.budget.used >= this.p2End) { this.p2Stopped = true; return; }
    this.budget.used++;
    this.nodesP2++;
    const h = this.h2(cp, ep, sp);
    if (h === 0) {
      this.p2Found = this.p2Path.slice(0, depth);
      this.p2Stopped = true;
      return;
    }
    if (depth + h > limit) return;
    const oCp = this.p2OrdCp[depth];
    const oEp = this.p2OrdEp[depth];
    const oSp = this.p2OrdSp[depth];
    const oH = this.p2OrdH[depth];
    const oM = this.p2OrdMoves[depth];
    const T = this.T;
    let n = 0;
    for (let i = 0; i < 10; i++) {
      const m = G1_MOVES[i];
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (face === OPPOSITE(prevFace) && face < prevFace) continue;
      const ncp = T.cp18[cp * 18 + m];
      const nep = T.ep10[ep * 10 + i];
      const nsp = T.sp10[sp * 10 + i];
      oCp[n] = ncp;
      oEp[n] = nep;
      oSp[n] = nsp;
      oH[n] = this.h2(ncp, nep, nsp);
      oM[n] = i;
      n++;
    }
    for (let i = 1; i < n; i++) {
      const hv = oH[i];
      const mv = oM[i];
      const cv = oCp[i];
      const ev = oEp[i];
      const sv = oSp[i];
      let j = i - 1;
      while (j >= 0 && oH[j] > hv) {
        oH[j + 1] = oH[j]; oM[j + 1] = oM[j];
        oCp[j + 1] = oCp[j]; oEp[j + 1] = oEp[j]; oSp[j + 1] = oSp[j];
        j--;
      }
      oH[j + 1] = hv; oM[j + 1] = mv;
      oCp[j + 1] = cv; oEp[j + 1] = ev; oSp[j + 1] = sv;
    }
    for (let i = 0; i < n; i++) {
      const gi = oM[i];
      this.p2Path[depth] = G1_MOVES[gi];
      this.dfs2(oCp[i], oEp[i], oSp[i], depth + 1, limit, (G1_MOVES[gi] / 3) | 0);
      if (this.p2Stopped) return;
    }
  }

  // --- Whole cube ------------------------------------------------------
  // Solve one cube within the absolute node cap `end`. Returns the best
  // verified move list found (in the cube's own orientation), or null.
  // `target` is a length worth stopping at: once best is at most target
  // the hunt ends early, because further search is unlikely to pay.
  solveCube(cube, end, target) {
    let best = null;
    let bestLen = 25;
    const accept = (moves) => {
      if (moves === null) return false;
      const simp = simplify(moves);
      if (simp.length >= bestLen) return false;
      // Verify by replaying on the original cube before trusting it.
      if (!cube.clone().apply(simp).isSolved()) return false;
      best = simp;
      bestLen = simp.length;
      return true;
    };

    // Build the task list: six views x (forward, inverse).
    const tasks = [];
    for (let vi = 0; vi < VIEWS.length; vi++) {
      const view = VIEWS[vi];
      const rotated = rotateCube(cube, view);
      if (rotated === null) continue;
      tasks.push({ view, state: rotated, inverse: false });
      tasks.push({ view, state: rotated.inverse(), inverse: true });
    }

    // Stage one: secure a solution fast (identity view, forward, a
    // hundred phase-1 solutions at the shortest depths, optimal phase 2
    // on the best-ranked few).
    this.runTask(tasks[0], end, 100, 30000, target, accept, () => bestLen);
    if (best !== null && bestLen <= target) return best;

    // Stage two: hunt shorter totals across every task, in turn, while
    // budget remains. Each task gets a slice of what is left; tasks that
    // run dry simply yield nothing.
    for (let ti = 1; ti < tasks.length; ti++) {
      if (this.budget.used >= end || bestLen <= target) break;
      const task = tasks[ti];
      const share = Math.floor((end - this.budget.used) / (tasks.length - ti));
      const taskEnd = Math.min(end, this.budget.used + share);
      this.runTask(task, taskEnd, 2000, 10000, target, accept, () => bestLen);
    }
    return best;
  }

  // One task (a rotated cube, forward or inverse) within node cap `end`:
  // walk phase-1 depths upward, enumerate G1 cubes, rank them by the
  // phase-2 sum, and run a capped phase-2 search on the promising ones.
  // `maxSols` caps the leaves per depth; `p2cap` caps the nodes of one
  // phase-2 call; `getBest` reads the current best length (it shrinks as
  // we improve).
  runTask(task, end, maxSols, p2cap, target, accept, getBest) {
    const { view, state, inverse } = task;
    const h1min = this.h1(twistOf(state.co), flipOf(state.eo), sliceOf(state.ep));
    let d1 = h1min;
    while (d1 <= 13 && d1 < getBest() && this.budget.used < end) {
      const depthEnd = Math.min(end, this.budget.used + Math.max(50000, Math.floor((end - this.budget.used) / 3)));
      const leaves = [];
      this.enumeratePhase1(state, d1, maxSols, depthEnd, (cp, ep, sp, len, path) => {
        const bound = this.h2(cp, ep, sp);
        if (d1 + bound >= getBest()) return true; // cannot improve
        leaves.push([this.h2sum(cp, ep, sp), cp, ep, sp, path]);
        return true;
      });
      // Best-ranked first: the smallest phase-2 sum is most likely to
      // finish short, so it earns the phase-2 budget first.
      leaves.sort((a, b) => a[0] - b[0]);
      const topN = Math.min(leaves.length, 25);
      for (let li = 0; li < topN; li++) {
        if (this.budget.used >= end || getBest() <= target) break;
        const [, cp, ep, sp, s1] = leaves[li];
        const maxD2 = getBest() - d1 - 1;
        if (maxD2 < 0) continue;
        if (this.h2(cp, ep, sp) > maxD2) continue;
        const callEnd = Math.min(end, this.budget.used + p2cap);
        const s2 = this.phase2(cp, ep, sp, maxD2, callEnd);
        if (s2 === null) continue;
        const total = s1.concat(s2);
        const back = inverse ? reverseInvert(unrotateMoves(total, view)) : unrotateMoves(total, view);
        accept(back);
      }
      d1++;
    }
  }
}

export function movesToString(moves) {
  return moves.map((m) => {
    const faces = 'URFDLB';
    return faces[(m / 3) | 0] + ['', '2', "'"][m % 3];
  }).join(' ');
}
