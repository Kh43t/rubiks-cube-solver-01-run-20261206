// Coordinates, move tables and pruning tables.
//
// Phase 1 tracks twist (corner orientation, 3^7 = 2187), flip (edge
// orientation, 2^11 = 2048) and slice (which 4 of the 12 edge slots hold a
// middle-slice edge, C(12,4) = 495). Phase 2 tracks corner permutation
// (8! = 40320), the permutation of the eight U/D-layer edges (8! = 40320)
// and the permutation of the four middle-slice edges (4! = 24).
//
// Every table is generated at run time from the cubie model: decode a
// coordinate into a partial cube, apply a move, encode the result. Nothing
// is read from disk and no wall clock is consulted, so the work is a fixed
// function of the table sizes and two runs behave identically.
//
// The pruning tables are two-coordinate breadth-first searches from the
// solved coordinate: p1TF is the exact distance to fix twist+flip, p1TS
// and p1FS the exact distances to fix twist+slice and flip+slice, p2CS
// and p2ES the exact distances inside G1 to fix corner-perm+slice-perm
// and edge-perm+slice-perm. A coordinate pair's table value lower-bounds
// the moves still needed, so the maximum over the tables is the heuristic
// the searches use.

import { applyFlat, FLAT18, QUARTER_FLAT } from './model.ts';

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function Cnk(n, k) {
  if (n < k || k < 0) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// --- Encoders: cubie state -> coordinate -------------------------------

// Corner twist, little-endian base 3 over co[0..6] (co[7] is determined).
export function twistOf(co) {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}

// Edge flip, little-endian base 2 over eo[0..10] (eo[11] is determined).
export function flipOf(eo) {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}

// Rank of the 4-subset of slots holding a middle-slice edge (edge 8..11),
// flipped so the solved cube (slice edges in slots 8..11) is 0.
export function sliceOf(ep) {
  const pos = [];
  for (let s = 0; s < 12; s++) if (ep[s] >= 8) pos.push(s);
  const rank = Cnk(pos[3], 4) + Cnk(pos[2], 3) + Cnk(pos[1], 2) + Cnk(pos[0], 1);
  return 494 - rank;
}

// Lehmer code of a permutation (array of distinct values 0..n-1).
function lehmer(perm) {
  const n = perm.length;
  let code = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (perm[j] < perm[i]) smaller++;
    code += smaller * FACT[n - 1 - i];
  }
  return code;
}

export function cpOf(cp) {
  return lehmer(cp);
}

// Lehmer code of the eight U/D-layer edges (values 0..7) in slot order.
// Computed backwards with a bitmask of the values already seen, so no
// buffer is allocated: for each edge, the Lehmer digit is the count of
// smaller values after it, which is the popcount of the mask below it.
function popcount8(x) {
  let n = 0;
  while (x !== 0) { n += x & 1; x >>= 1; }
  return n;
}

export function epOf(ep) {
  let code = 0;
  let mask = 0;
  let idx = 0;
  for (let s = 11; s >= 0; s--) {
    const v = ep[s];
    if (v < 8) {
      code += popcount8(mask & ((1 << v) - 1)) * FACT[idx];
      mask |= 1 << v;
      idx++;
    }
  }
  return code;
}

// Lehmer code of the four middle-slice edges (values 0..3) in slot order.
export function spOf(ep) {
  let code = 0;
  let mask = 0;
  let idx = 0;
  for (let s = 11; s >= 0; s--) {
    const v = ep[s];
    if (v >= 8) {
      const w = v - 8;
      code += popcount8(mask & ((1 << w) - 1)) * FACT[idx];
      mask |= 1 << w;
      idx++;
    }
  }
  return code;
}

function unlehmer(code, n) {
  const avail = new Array(n);
  for (let i = 0; i < n; i++) avail[i] = i;
  const out = new Array(n);
  let remaining = n;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (code / f) | 0;
    code -= d * f;
    out[i] = avail[d];
    // Remove avail[d] by shifting the tail down (n <= 8, no splice).
    for (let j = d; j < remaining - 1; j++) avail[j] = avail[j + 1];
    remaining--;
  }
  return out;
}

// --- Decoders: coordinate -> partial cubie state (rest identity) ------
// Each decoder fills the four plain arrays (cp, co, ep, eo) in place:
// identity everywhere except the part the coordinate defines. The table
// builders reuse one set of scratch arrays for every value, so building
// a table allocates nothing per value.

// (The old decodeTwist/decodeFlip/... helpers that returned a CubeState
// are gone; the builders below work on plain arrays through applyFlat.)

function identityInto(cp, co, ep, eo) {
  for (let i = 0; i < 8; i++) { cp[i] = i; co[i] = 0; }
  for (let i = 0; i < 12; i++) { ep[i] = i; eo[i] = 0; }
}

function decodeTwistInto(t, cp, co, ep, eo) {
  identityInto(cp, co, ep, eo);
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
}

function decodeFlipInto(f, cp, co, ep, eo) {
  identityInto(cp, co, ep, eo);
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    eo[i] = f % 2;
    sum += eo[i];
    f = (f / 2) | 0;
  }
  eo[11] = sum % 2;
}

function decodeSliceInto(s, cp, co, ep, eo) {
  identityInto(cp, co, ep, eo);
  const pos = new Array(4);
  let rest = 494 - s;
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (Cnk(p + 1, k + 1) <= rest) p++;
    pos[k] = p;
    rest -= Cnk(p, k + 1);
  }
  const inSlice = new Set(pos);
  let oi = 0;
  let si = 0;
  for (let slot = 0; slot < 12; slot++) {
    ep[slot] = inSlice.has(slot) ? 8 + si++ : oi++;
  }
}

function decodeCpInto(code, cp, co, ep, eo) {
  identityInto(cp, co, ep, eo);
  const vals = unlehmer(code, 8);
  for (let i = 0; i < 8; i++) cp[i] = vals[i];
}

function decodeEpInto(code, cp, co, ep, eo) {
  identityInto(cp, co, ep, eo);
  const vals = unlehmer(code, 8);
  let vi = 0;
  for (let s = 0; s < 12; s++) if (ep[s] < 8) ep[s] = vals[vi++];
}

function decodeSpInto(code, cp, co, ep, eo) {
  identityInto(cp, co, ep, eo);
  const vals = unlehmer(code, 4);
  let vi = 0;
  for (let s = 0; s < 12; s++) if (ep[s] >= 8) ep[s] = 8 + vals[vi++];
}

// --- Move tables --------------------------------------------------------

// Quarter-turn table for one coordinate: q[v*6 + f] is the coordinate
// after a quarter turn of face f. The 18-move table is then derived by
// composing quarter turns (power+1 applications of the face's turn).
// This composition is only valid for coordinates whose transition under a
// quarter turn depends on the coordinate alone (twist, flip, slice,
// corner permutation). The edge coordinates below are NOT closed under
// quarter turns — a quarter turn mixes U/D edges with slice edges, so
// their transition depends on more than the coordinate — and they get
// their own tables, built directly from the G1 moves (inside G1 the slice
// edges stay in the slice, so the transitions are closed there).
// All move tables are Uint16: every coordinate value is below 65536.
// The builders work on plain arrays through applyFlat and reuse one set
// of scratch arrays for every value, so they allocate nothing per value.
function buildQuarterTable(size, decodeInto, encodeFrom) {
  const q = new Uint16Array(size * 6);
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const ocp = new Array(8);
  const oco = new Array(8);
  const oep = new Array(12);
  const oeo = new Array(12);
  for (let v = 0; v < size; v++) {
    decodeInto(v, cp, co, ep, eo);
    for (let f = 0; f < 6; f++) {
      applyFlat(cp, co, ep, eo, QUARTER_FLAT[f], ocp, oco, oep, oeo);
      q[v * 6 + f] = encodeFrom(ocp, oco, oep, oeo);
    }
  }
  return q;
}

function expandTo18(q, size) {
  const t = new Uint16Array(size * 18);
  for (let v = 0; v < size; v++) {
    for (let f = 0; f < 6; f++) {
      const once = q[v * 6 + f];
      const twice = q[once * 6 + f];
      const thrice = q[twice * 6 + f];
      t[v * 18 + f * 3] = once;
      t[v * 18 + f * 3 + 1] = twice;
      t[v * 18 + f * 3 + 2] = thrice;
    }
  }
  return t;
}

// Move table for an edge coordinate under the ten G1 moves only: entry
// [v*10 + i] is the coordinate after G1 move i, applied directly to the
// decoded (G1) state — never composed through a quarter turn.
function buildG1Table(size, decodeInto, encodeFrom) {
  const t = new Uint16Array(size * 10);
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  const ocp = new Array(8);
  const oco = new Array(8);
  const oep = new Array(12);
  const oeo = new Array(12);
  for (let v = 0; v < size; v++) {
    decodeInto(v, cp, co, ep, eo);
    for (let i = 0; i < 10; i++) {
      applyFlat(cp, co, ep, eo, FLAT18[G1_MOVES[i]], ocp, oco, oep, oeo);
      t[v * 10 + i] = encodeFrom(ocp, oco, oep, oeo);
    }
  }
  return t;
}

// --- Pruning tables (breadth-first search from solved) ------------------

// Exact distances over a pair of coordinates. movesA/movesB are parallel
// lists of table indices (one per move) into the two move tables, whose
// strides are strideA/strideB. The index is a * sizeB + b; dist[0] = 0 is
// the solved pair.
//
// The search is level-synchronous (the depth is the level counter, never
// read back from the table) and tracks visited states in a bitset, which
// is small enough to stay in cache while the distance table itself is
// only written, never read, in the hot loop. When sizeB is a power of two
// the pair index splits with shifts instead of a division.
export function bfsPair(sizeA, sizeB, moveA, strideA, movesA, moveB, strideB, movesB) {
  const size = sizeA * sizeB;
  const dist = new Uint8Array(size);
  const seen = new Uint8Array((size + 7) >> 3);
  seen[0] = 1;
  dist[0] = 0;
  const queue = new Int32Array(size);
  let head = 0;
  let tail = 0;
  queue[tail++] = 0;
  let depth = 1;
  const nm = movesA.length;
  const pow2 = (sizeB & (sizeB - 1)) === 0;
  const shift = pow2 ? 31 - Math.clz32(sizeB) : 0;
  const mask = sizeB - 1;
  while (head < tail) {
    const levelEnd = tail;
    while (head < levelEnd) {
      const cur = queue[head++];
      let a;
      let b;
      if (pow2) {
        a = cur >> shift;
        b = cur & mask;
      } else {
        a = (cur / sizeB) | 0;
        b = cur % sizeB;
      }
      const baseA = a * strideA;
      const baseB = b * strideB;
      for (let i = 0; i < nm; i++) {
        const nxt = moveA[baseA + movesA[i]] * sizeB + moveB[baseB + movesB[i]];
        const byte = seen[nxt >> 3];
        if (((byte >> (nxt & 7)) & 1) === 0) {
          seen[nxt >> 3] = byte | (1 << (nxt & 7));
          dist[nxt] = depth;
          queue[tail++] = nxt;
        }
      }
    }
    depth++;
  }
  return dist;
}

const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
// Phase-2 moves: U, U2, U', D, D2, D', R2, L2, F2, B2.
export const G1_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const ALL_G1 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export function buildAllTables() {
  const twistQ = buildQuarterTable(2187, decodeTwistInto, (cp, co, ep, eo) => twistOf(co));
  const flipQ = buildQuarterTable(2048, decodeFlipInto, (cp, co, ep, eo) => flipOf(eo));
  const sliceQ = buildQuarterTable(495, decodeSliceInto, (cp, co, ep, eo) => sliceOf(ep));
  const cpQ = buildQuarterTable(40320, decodeCpInto, (cp, co, ep, eo) => cpOf(cp));

  const twist18 = expandTo18(twistQ, 2187);
  const flip18 = expandTo18(flipQ, 2048);
  const slice18 = expandTo18(sliceQ, 495);
  const cp18 = expandTo18(cpQ, 40320);
  // Edge coordinates: G1 tables only (stride 10), built directly.
  const ep10 = buildG1Table(40320, decodeEpInto, (cp, co, ep, eo) => epOf(ep));
  const sp10 = buildG1Table(24, decodeSpInto, (cp, co, ep, eo) => spOf(ep));

  const p1TF = bfsPair(2187, 2048, twist18, 18, ALL18, flip18, 18, ALL18);
  const p1TS = bfsPair(2187, 495, twist18, 18, ALL18, slice18, 18, ALL18);
  const p1FS = bfsPair(2048, 495, flip18, 18, ALL18, slice18, 18, ALL18);
  // Phase 2: cp uses the 18-stride table (G1 move numbers), ep/sp the
  // 10-stride G1 tables (G1 move indices).
  const p2CS = bfsPair(40320, 24, cp18, 18, G1_MOVES, sp10, 10, ALL_G1);
  const p2ES = bfsPair(40320, 24, ep10, 10, ALL_G1, sp10, 10, ALL_G1);

  return {
    twist18, flip18, slice18, cp18, ep10, sp10,
    p1TF, p1TS, p1FS, p2CS, p2ES,
  };
}
