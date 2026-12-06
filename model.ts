// Cubie model for the Rubik's Cube solver.
//
// A cube state is four flat arrays: cp/co for the eight corners, ep/eo for
// the twelve edges. Faces are U=0, R=1, F=2, D=3, L=4, B=5; a move is
// face*3 + power where power 0 is a clockwise quarter turn (seen looking at
// the face), 1 is a half turn and 2 is a counter-clockwise quarter turn.
// Every move counts one in the half-turn metric.
//
// Corners sit at URF=0, UFL=1, ULB=2, UBR=3, DFR=4, DLF=5, DBL=6, DRB=7.
// Edges sit at UR=0, UF=1, UL=2, UB=3, DR=4, DF=5, DL=6, DB=7, FR=8,
// FL=9, BL=10, BR=11. Corner twist 0 means the corner's U/D colour lies on
// the U/D face; edge flip 0 means the edge's U/D colour (F/B for the middle
// slice) lies on the first facelet of the edge's pair below.
//
// Facelet strings are Kociemba's: 54 letters, faces in U R F D L B order,
// nine facelets each, row by row as seen from outside with U up for the
// side faces. The solved cube reads U*9 R*9 F*9 D*9 L*9 B*9.

export const FACE_LETTERS = 'URFDLB';

// One quarter turn, as a flat list of 40 numbers:
//   cp[8], co[8], ep[12], eo[12]
// Applying a turn t to a state s moves the piece now at position `to` from
// position t.cp[to] (corners) / t.ep[to] (edges) and adds t.co[to] /
// t.eo[to] to its orientation. These are the cube's geometry; the values
// follow the kit's subject/cube.mjs (BASIC), re-laid-out flat.
export const QUARTER_FLAT = [
  // U
  [3, 0, 1, 2, 4, 5, 6, 7, 0, 0, 0, 0, 0, 0, 0, 0,
   3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // R
  [4, 1, 2, 0, 7, 5, 6, 3, 2, 0, 0, 1, 1, 0, 0, 2,
   8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // F
  [1, 5, 2, 3, 0, 4, 6, 7, 1, 2, 0, 0, 2, 1, 0, 0,
   0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  // D
  [0, 1, 2, 3, 5, 6, 7, 4, 0, 0, 0, 0, 0, 0, 0, 0,
   0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // L
  [0, 2, 6, 3, 4, 1, 5, 7, 0, 1, 2, 0, 0, 2, 1, 0,
   0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  // B
  [0, 1, 3, 7, 4, 5, 2, 6, 0, 0, 1, 2, 0, 0, 2, 1,
   0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Split the flat turns into per-face pieces the hot code can index.
export const TURN_CP = [];
export const TURN_CO = [];
export const TURN_EP = [];
export const TURN_EO = [];
for (let f = 0; f < 6; f++) {
  const t = QUARTER_FLAT[f];
  TURN_CP.push(t.slice(0, 8));
  TURN_CO.push(t.slice(8, 16));
  TURN_EP.push(t.slice(16, 28));
  TURN_EO.push(t.slice(28, 40));
}

// The 18 moves, face*3+power, as quarter-turn counts per face.
export function moveFace(m) { return (m / 3) | 0; }
export function movePower(m) { return m % 3; }
export function moveName(m) {
  return FACE_LETTERS[(m / 3) | 0] + ['', '2', "'"][m % 3];
}
export function invertMove(m) {
  const p = m % 3;
  return (m - p) + (p === 0 ? 2 : p === 2 ? 0 : 1);
}

// Facelet index of (face, 1..9), row by row.
const idx = (face, n) => 9 * FACE_LETTERS.indexOf(face) + n - 1;

// The three facelets of each corner, first the U/D facelet, then the other
// two clockwise as seen from outside the corner.
const CORNER_FACELETS = [
  [idx('U', 9), idx('R', 1), idx('F', 3)],
  [idx('U', 7), idx('F', 1), idx('L', 3)],
  [idx('U', 1), idx('L', 1), idx('B', 3)],
  [idx('U', 3), idx('B', 1), idx('R', 3)],
  [idx('D', 3), idx('F', 9), idx('R', 7)],
  [idx('D', 1), idx('L', 9), idx('F', 7)],
  [idx('D', 7), idx('B', 9), idx('L', 7)],
  [idx('D', 9), idx('R', 9), idx('B', 7)],
];
// The two facelets of each edge, first the U/D (or F/B) facelet.
const EDGE_FACELETS = [
  [idx('U', 6), idx('R', 2)], [idx('U', 8), idx('F', 2)],
  [idx('U', 4), idx('L', 2)], [idx('U', 2), idx('B', 2)],
  [idx('D', 6), idx('R', 8)], [idx('D', 2), idx('F', 8)],
  [idx('D', 4), idx('L', 8)], [idx('D', 8), idx('B', 8)],
  [idx('F', 6), idx('R', 4)], [idx('F', 4), idx('L', 6)],
  [idx('B', 6), idx('L', 4)], [idx('B', 4), idx('R', 6)],
];
const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export class CubeState {
  cp;
  co;
  ep;
  eo;
  constructor(cp, co, ep, eo) {
    this.cp = cp ?? [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = co ?? [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = ep ?? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = eo ?? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() {
    return new CubeState(this.cp.slice(), this.co.slice(), this.ep.slice(), this.eo.slice());
  }
  // Compose this state with one quarter turn of `face` on the right.
  quarter(face) {
    const p = TURN_CP[face];
    const o = TURN_CO[face];
    const q = TURN_EP[face];
    const r = TURN_EO[face];
    const cp = new Array(8);
    const co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = p[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + o[to]) % 3;
    }
    const ep = new Array(12);
    const eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = q[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + r[to]) % 2;
    }
    this.cp = cp; this.co = co; this.ep = ep; this.eo = eo;
    return this;
  }
  // Apply move number m (face*3+power).
  turn(m) {
    const face = (m / 3) | 0;
    const times = (m % 3) + 1;
    for (let k = 0; k < times; k++) this.quarter(face);
    return this;
  }
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }
  // The group inverse: applying it after this state returns to solved.
  inverse() {
    const cp = new Array(8);
    const co = new Array(8);
    for (let i = 0; i < 8; i++) {
      cp[this.cp[i]] = i;
      co[this.cp[i]] = (3 - this.co[i]) % 3;
    }
    const ep = new Array(12);
    const eo = new Array(12);
    for (let i = 0; i < 12; i++) {
      ep[this.ep[i]] = i;
      eo[this.ep[i]] = this.eo[i];
    }
    return new CubeState(cp, co, ep, eo);
  }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACE_LETTERS[i];
    for (let i = 0; i < 8; i++) {
      for (let n = 0; n < 3; n++) {
        out[CORNER_FACELETS[i][(n + this.co[i]) % 3]] = CORNER_COLORS[this.cp[i]][n];
      }
    }
    for (let i = 0; i < 12; i++) {
      for (let n = 0; n < 2; n++) {
        out[EDGE_FACELETS[i][(n + this.eo[i]) % 2]] = EDGE_COLORS[this.ep[i]][n];
      }
    }
    return out.join('');
  }
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_LETTERS[i]) return null;
    const c = new CubeState();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELETS[i][ori]] !== 'U' && s[CORNER_FACELETS[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELETS[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELETS[i][(ori + 2) % 3]];
      const first = s[CORNER_FACELETS[i][ori]];
      const j = CORNER_COLORS.findIndex((cc) => cc[0] === first && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELETS[i][0]];
      const b = s[EDGE_FACELETS[i][1]];
      let j = EDGE_COLORS.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLORS.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

// The 18 moves as flat 40-number arrays [cp(8), co(8), ep(12), eo(12)],
// built once by composing the quarter turns. Used by the table builders
// to apply a move to plain arrays without allocating a CubeState.
export const FLAT18 = (() => {
  const out = [];
  for (let m = 0; m < 18; m++) {
    const c = new CubeState();
    c.turn(m);
    out.push([...c.cp, ...c.co, ...c.ep, ...c.eo]);
  }
  return out;
})();

// Apply a flat move to plain arrays, writing the result into the provided
// output arrays (which must be distinct from the inputs). No allocation.
export function applyFlat(cp, co, ep, eo, flat, ocp, oco, oep, oeo) {
  for (let to = 0; to < 8; to++) {
    const from = flat[to];
    ocp[to] = cp[from];
    oco[to] = (co[from] + flat[8 + to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = flat[16 + to];
    oep[to] = ep[from];
    oeo[to] = (eo[from] + flat[28 + to]) % 2;
  }
}

// Parse "U R2 F'" style text into move numbers, or null on a bad token.
export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACE_LETTERS.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

// Merge adjacent moves on the same face (U U -> U2, U U' -> nothing, ...).
export function simplify(moves) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    if (out.length > 0 && ((out[out.length - 1] / 3) | 0) === face) {
      const prev = out.pop();
      const total = (((prev % 3) + 1 + (m % 3) + 1) % 4);
      if (total === 1) out.push(face * 3);
      else if (total === 2) out.push(face * 3 + 1);
      else if (total === 3) out.push(face * 3 + 2);
    } else {
      out.push(m);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Whole-cube rotations, from 3x3 matrices. A rotation is a flat 9-number
// row-major matrix; the group of 24 is grown from two generator matrices
// (X: U -> F, Y: F -> R) by breadth-first composition. A facelet is located
// by its 3D point and outward normal; applying the matrix to both gives the
// facelet it moves to. A view is a rotation used as "which face is up":
// the solver works on the rotated cube, then maps its moves back with the
// inverse face map.
// ---------------------------------------------------------------------------

// 3D point of facelet (face, row, col), faces seen from outside, U up for
// the side faces. Axes: x L(-1)->R(+1), y D(-1)->U(+1), z B(-1)->F(+1).
function faceletPoint(face, r, c) {
  switch (face) {
    case 0: return [c - 1, 1, r - 1];
    case 1: return [1, 1 - r, 1 - c];
    case 2: return [c - 1, 1 - r, 1];
    case 3: return [c - 1, -1, 1 - r];
    case 4: return [-1, 1 - r, c - 1];
    default: return [1 - c, 1 - r, -1];
  }
}
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
const keyOf = (p, n) => `${p[0]},${p[1]},${p[2]}|${n[0]},${n[1]},${n[2]}`;

function buildPointIndex() {
  const map = new Map();
  for (let face = 0; face < 6; face++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        map.set(keyOf(faceletPoint(face, r, c), FACE_NORMALS[face]), face * 9 + r * 3 + c);
      }
    }
  }
  return map;
}

function matMul(a, b) {
  // (a*b) applied to p is a applied after b.
  const out = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return out;
}
function matVec(m, p) {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2],
    m[3] * p[0] + m[4] * p[1] + m[5] * p[2],
    m[6] * p[0] + m[7] * p[1] + m[8] * p[2],
  ];
}
const matKey = (m) => m.join(',');

// All 24 rotations, BFS order from the identity using X and Y.
function allRotations() {
  const X = [1, 0, 0, 0, 0, -1, 0, 1, 0]; // U -> F
  const Y = [0, 0, 1, 0, 1, 0, -1, 0, 0]; // F -> R
  const seen = new Map();
  const list = [];
  const ident = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  seen.set(matKey(ident), 0);
  list.push(ident);
  for (let i = 0; i < list.length; i++) {
    for (const g of [X, Y]) {
      const nxt = matMul(g, list[i]);
      const k = matKey(nxt);
      if (!seen.has(k)) {
        seen.set(k, list.length);
        list.push(nxt);
      }
    }
  }
  return list;
}

// For a rotation matrix: the facelet permutation (sticker i moves to
// perm[i]) and the face map (face f is carried to face map[f]).
function describeRotation(m, pointIndex) {
  const perm = new Array(54);
  for (let face = 0; face < 6; face++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const from = face * 9 + r * 3 + c;
        const to = pointIndex.get(keyOf(matVec(m, faceletPoint(face, r, c)), matVec(m, FACE_NORMALS[face])));
        perm[from] = to;
      }
    }
  }
  const map = new Array(6);
  for (let f = 0; f < 6; f++) {
    const moved = matVec(m, FACE_NORMALS[f]);
    map[f] = moved[1] === 1 ? 0 : moved[0] === 1 ? 1 : moved[2] === 1 ? 2
      : moved[1] === -1 ? 3 : moved[0] === -1 ? 4 : 5;
  }
  const inv = new Array(6);
  for (let f = 0; f < 6; f++) inv[map[f]] = f;
  return { perm, faceMap: map, invFaceMap: inv };
}

// The six views: for each face, the first rotation (BFS order) that puts
// that face on top. Each view carries the facelet permutation, the colour
// relabelling (letterMap[f] = the face f is carried to) and the inverse
// face map used to translate solution moves back.
export const VIEWS = (() => {
  const pointIndex = buildPointIndex();
  const rots = allRotations();
  const views = [];
  for (let up = 0; up < 6; up++) {
    for (const m of rots) {
      const d = describeRotation(m, pointIndex);
      if (d.faceMap[up] === 0) {
        views.push({ name: FACE_LETTERS[up], perm: d.perm, letterMap: d.faceMap, invFaceMap: d.invFaceMap });
        break;
      }
    }
  }
  return views;
})();

// Rotate a cube by a view: stickers move by perm and their colours are
// relabelled by the rotation, so the result is the same physical cube
// described with another face up. Returns null if the relabelled facelets
// name no cube (never expected; a bug if it happens).
export function rotateCube(cube, view) {
  const s = cube.toFacelets().split('');
  const out = new Array(54);
  for (let i = 0; i < 54; i++) {
    out[view.perm[i]] = FACE_LETTERS[view.letterMap[FACE_LETTERS.indexOf(s[i])]];
  }
  return CubeState.fromFacelets(out.join(''));
}

// Map solution moves found on a rotated cube back to the original cube:
// a move on face g there is a move on the inverse-mapped face here.
export function unrotateMoves(moves, view) {
  return moves.map((m) => view.invFaceMap[(m / 3) | 0] * 3 + (m % 3));
}
