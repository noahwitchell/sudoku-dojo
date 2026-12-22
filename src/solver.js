// Sudoku Dojo logic engine. Shared by the game (browser) and tools/gen.js (node).
// A human-style solver: it only uses named techniques, always the easiest one available, so it can
//   - grade a puzzle by the hardest technique it needs,
//   - give hints that teach the next real step (with the cells to highlight and a plain-English reason),
//   - find real positions for lessons.
// Cells are 0..80 (row-major). Candidates are 9-bit masks (bit d-1 = digit d).
// Houses: 0-8 rows, 9-17 columns, 18-26 boxes (left to right, top to bottom).
(function (root) {
'use strict';
const ROW = i => (i / 9) | 0, COL = i => i % 9, BOX = i => ((i / 27) | 0) * 3 + (((i % 9) / 3) | 0);
const HOUSES = [];
for (let r = 0; r < 9; r++) HOUSES.push([0, 1, 2, 3, 4, 5, 6, 7, 8].map(c => r * 9 + c));
for (let c = 0; c < 9; c++) HOUSES.push([0, 1, 2, 3, 4, 5, 6, 7, 8].map(r => r * 9 + c));
for (let b = 0; b < 9; b++) { const h = []; const r0 = ((b / 3) | 0) * 3, c0 = (b % 3) * 3; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) h.push((r0 + r) * 9 + c0 + c); HOUSES.push(h); }
const CH = []; for (let i = 0; i < 81; i++) CH.push([ROW(i), 9 + COL(i), 18 + BOX(i)]);
const PEERS = []; const PEERSET = [];
for (let i = 0; i < 81; i++) { const s = new Set(); for (const h of CH[i]) for (const j of HOUSES[h]) if (j !== i) s.add(j); PEERS.push([...s]); PEERSET.push(s); }
const sees = (a, b) => a !== b && PEERSET[a].has(b);
const ALL = 511, bit = d => 1 << (d - 1);
const POP = new Uint8Array(512); for (let m = 1; m < 512; m++) POP[m] = POP[m >> 1] + (m & 1);
const DIG = []; for (let m = 0; m < 512; m++) { const a = []; for (let d = 1; d <= 9; d++) if (m & bit(d)) a.push(d); DIG.push(a); }

const houseName = h => h < 9 ? 'row ' + (h + 1) : h < 18 ? 'column ' + (h - 8) : 'box ' + (h - 17);
const listAnd = a => a.length < 2 ? String(a[0]) : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const listOr = a => a.length < 2 ? String(a[0]) : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1];

// ---------- technique catalog (tier: 0 gentle, 1 easy, 2 medium, 3 hard, 4 expert) ----------
const TECH = {
  fullHouse:   {name: 'Last empty cell', tier: 0, short: 'A row, column or box with one empty cell left.',
    look: 'Find a row, column or box with eight numbers filled in. The last cell gets the one number that is missing.',
    why: 'Every row, column and box holds 1 to 9 exactly once, so the missing number has nowhere else to go.'},
  hiddenSingle:{name: 'Hidden single', tier: 0, short: 'A number with only one possible spot in a row, column or box.',
    look: 'Pick a number and a box. Check the numbers already placed in the rows and columns that cross that box: they block cells. If only one cell is left open, the number goes there.',
    why: 'The box (or row, or column) must hold that number somewhere, and every other cell is blocked.'},
  nakedSingle: {name: 'Naked single', tier: 1, short: 'A cell that only one number can fill.',
    look: 'Pick an empty cell and list the numbers already in its row, column and box. If eight different numbers show up, the ninth is the answer.',
    why: 'A cell can only hold a number its row, column and box don\'t already have.'},
  pointing:    {name: 'Pointing', tier: 2, short: 'A number in a box is stuck on one line, so it leaves the rest of that line.',
    look: 'In one box, find a number whose possible spots all sit in the same row (or column). Then that row, outside this box, can\'t have that number.',
    why: 'The box has to put the number on that line, which uses up the line\'s one copy of it.'},
  claiming:    {name: 'Box/line claim', tier: 2, short: 'A number in a row is stuck in one box, so it leaves the rest of that box.',
    look: 'In one row (or column), find a number whose possible spots all sit in the same box. Then the other cells of that box can\'t have that number.',
    why: 'The row has to put the number inside that box, which uses up the box\'s one copy of it.'},
  nakedPair:   {name: 'Naked pair', tier: 2, short: 'Two cells in a house that share the same two options.',
    look: 'Find two cells in the same row, column or box whose notes are the same two numbers (say 3 and 8). Remove 3 and 8 from every other cell in that house.',
    why: 'Those two cells will hold 3 and 8 between them, in some order, so nothing else in the house can.'},
  hiddenPair:  {name: 'Hidden pair', tier: 3, short: 'Two numbers that can only go in the same two cells.',
    look: 'In one house, find two numbers that each have exactly two spots, and they\'re the same two cells. Clear every other note from those two cells.',
    why: 'Those two numbers have to fill those two cells, so the cells have no room for anything else.'},
  nakedTriple: {name: 'Naked triple', tier: 3, short: 'Three cells that only use three numbers between them.',
    look: 'Find three cells in one house whose notes only use three numbers in total (like 2/5, 5/9, 2/9). Remove those numbers from the rest of the house.',
    why: 'Three cells, three numbers: they use all three up, whichever way they fall.'},
  hiddenTriple:{name: 'Hidden triple', tier: 3, short: 'Three numbers that only fit in the same three cells.',
    look: 'In one house, find three numbers whose spots all fall within the same three cells. Clear other notes from those cells.',
    why: 'Those three numbers must fill those three cells.'},
  xWing:       {name: 'X-Wing', tier: 3, short: 'A number in two rows lines up in two columns, making a rectangle.',
    look: 'Pick a number. Find two rows where it has exactly two spots, and the spots line up in the same two columns. Remove that number from the rest of those two columns.',
    why: 'The two rows put their copies on opposite corners of the rectangle, either way round. Either way both columns are used up.'},
  nakedQuad:   {name: 'Naked quad', tier: 3, short: 'Four cells that only use four numbers between them.',
    look: 'Like a naked triple, with four cells and four numbers.',
    why: 'Four cells, four numbers: they use all four up.'},
  skyscraper:  {name: 'Skyscraper', tier: 4, short: 'Two two-spot lines that share one end.',
    look: 'Pick a number. Find two rows where it has exactly two spots, with one spot from each in the same column. The other two ends are the tops of the skyscraper: any cell that sees both tops can\'t have the number.',
    why: 'If one top isn\'t the number, its row forces the shared column, which forces the other top. So one of the tops is always the number.'},
  kite:        {name: '2-String Kite', tier: 4, short: 'A two-spot row and a two-spot column joined in a box.',
    look: 'Pick a number. Find a row and a column where it has exactly two spots each, with one end of each in the same box. Cells that see both far ends can\'t have the number.',
    why: 'The two near ends share a box, so at most one is the number. That forces at least one far end to be it.'},
  xyWing:      {name: 'XY-Wing', tier: 4, short: 'A two-option cell with two wings that both hide the same number.',
    look: 'Find a cell with two options, say 3/5. Find a cell it sees with 3/9, and another it sees with 5/9. Cells that see both wings can\'t be 9.',
    why: 'If the middle is 3, the 3/9 wing becomes 9. If it\'s 5, the 5/9 wing becomes 9. One wing is always 9.'},
  xyzWing:     {name: 'XYZ-Wing', tier: 4, short: 'An XY-Wing whose middle cell also holds the shared number.',
    look: 'Find a cell with three options, say 3/5/9, and two cells it sees with 3/9 and 5/9. Cells that see all three can\'t be 9.',
    why: 'Whatever the middle turns out to be, one of the three cells ends up as 9.'},
  swordfish:   {name: 'Swordfish', tier: 4, short: 'An X-Wing stretched across three rows and three columns.',
    look: 'Pick a number. Find three rows where its spots all fall inside the same three columns. Remove it from the rest of those columns.',
    why: 'Three rows need three copies, and they can only sit in those three columns, which uses those columns up.'},
};
const ORDER = ['fullHouse', 'hiddenSingle', 'nakedSingle', 'pointing', 'claiming', 'nakedPair', 'hiddenPair', 'nakedTriple', 'hiddenTriple', 'xWing', 'nakedQuad',
  'skyscraper', 'kite', 'xyWing', 'xyzWing', 'swordfish'];
const LEVELS = [
  {key: 'gentle', name: 'Gentle', blurb: 'Lots of help. Hidden singles only.'},
  {key: 'easy', name: 'Easy', blurb: 'Singles only. No notes needed.'},
  {key: 'medium', name: 'Medium', blurb: 'Singles plus pointing and pairs. A little push.'},
  {key: 'hard', name: 'Hard', blurb: 'Hidden pairs, triples and the X-Wing.'},
  {key: 'expert', name: 'Expert', blurb: 'Wings, kites, skyscrapers and the Swordfish.'},
];

// ---------- state ----------
function parse(s) { const g = new Int8Array(81); for (let i = 0; i < 81; i++) { const ch = s[i]; g[i] = ch >= '1' && ch <= '9' ? +ch : 0; } return g; }
function str(g) { let s = ''; for (let i = 0; i < 81; i++) s += g[i] || '.'; return s; }
function cands(g) {
  const c = new Uint16Array(81);
  for (let i = 0; i < 81; i++) {
    if (g[i]) continue;
    let m = ALL; for (const j of PEERS[i]) if (g[j]) m &= ~bit(g[j]);
    c[i] = m;
  }
  return c;
}
function place(st, i, d) { st.g[i] = d; st.c[i] = 0; const b = ~bit(d); for (const j of PEERS[i]) st.c[j] &= b; }
function apply(st, step) {
  for (const [i, d] of step.elim || []) st.c[i] &= ~bit(d);
  if (step.place) place(st, step.place[0], step.place[1]);
}

// ---------- step finders: each returns a step or null ----------
// step = {t, place:[cell,d]|null, elim:[[cell,d]...], house, houses:[], cells:[] (pattern), digits:[], from:[] (cells that block), target}
function fullHouse(st) {
  for (let h = 0; h < 27; h++) {
    let empty = -1, n = 0, m = ALL;
    for (const i of HOUSES[h]) { if (st.g[i]) m &= ~bit(st.g[i]); else { empty = i; n++; } }
    if (n === 1 && POP[m] === 1) return {t: 'fullHouse', place: [empty, DIG[m][0]], house: h, cells: [], digits: DIG[m]};
  }
  return null;
}
function hiddenSingle(st) {
  const order = [18, 19, 20, 21, 22, 23, 24, 25, 26, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (const h of order) {
    let have = 0; for (const i of HOUSES[h]) if (st.g[i]) have |= bit(st.g[i]);
    for (let d = 1; d <= 9; d++) {
      if (have & bit(d)) continue;
      let spot = -1, n = 0;
      for (const i of HOUSES[h]) if (st.c[i] & bit(d)) { spot = i; n++; }
      if (n === 1) {
        // blockers: a placed d that sees each other empty cell of the house (only for teaching; may be empty if eliminated by notes)
        const from = new Set(); let all = true;
        for (const i of HOUSES[h]) if (!st.g[i] && i !== spot) { let f = -1; for (const j of PEERS[i]) if (st.g[j] === d && !HOUSES[h].includes(j)) { f = j; break; } if (f < 0) all = false; else from.add(f); }
        return {t: 'hiddenSingle', place: [spot, d], house: h, cells: [], digits: [d], from: [...from], allFrom: all};
      }
    }
  }
  return null;
}
function nakedSingle(st) {
  for (let i = 0; i < 81; i++) if (!st.g[i] && POP[st.c[i]] === 1) return {t: 'nakedSingle', place: [i, DIG[st.c[i]][0]], house: null, cells: [], digits: DIG[st.c[i]]};
  return null;
}
function spots(st, h, d) { const a = []; for (const i of HOUSES[h]) if (st.c[i] & bit(d)) a.push(i); return a; }
function pointing(st) {
  for (let b = 18; b < 27; b++) for (let d = 1; d <= 9; d++) {
    const sp = spots(st, b, d); if (sp.length < 2) continue;
    for (const line of [ROW, i => 9 + COL(i)].map(f => sp.every(i => f(i) === f(sp[0])) ? f(sp[0]) : -1)) {
      if (line < 0) continue;
      const elim = HOUSES[line].filter(i => !HOUSES[b].includes(i) && (st.c[i] & bit(d))).map(i => [i, d]);
      if (elim.length) return {t: 'pointing', elim, house: b, houses: [b, line], cells: sp, digits: [d]};
    }
  }
  return null;
}
function claiming(st) {
  for (let h = 0; h < 18; h++) for (let d = 1; d <= 9; d++) {
    const sp = spots(st, h, d); if (sp.length < 2) continue;
    const b = 18 + BOX(sp[0]); if (!sp.every(i => 18 + BOX(i) === b)) continue;
    const elim = HOUSES[b].filter(i => !HOUSES[h].includes(i) && (st.c[i] & bit(d))).map(i => [i, d]);
    if (elim.length) return {t: 'claiming', elim, house: h, houses: [h, b], cells: sp, digits: [d]};
  }
  return null;
}
function combos(arr, n, start = 0, pre = [], out = []) {
  if (pre.length === n) { out.push(pre.slice()); return out; }
  for (let k = start; k < arr.length; k++) { pre.push(arr[k]); combos(arr, n, k + 1, pre, out); pre.pop(); }
  return out;
}
const HORDER = [18, 19, 20, 21, 22, 23, 24, 25, 26, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
function nakedSubset(n, t) {
  return st => {
    for (const h of HORDER) {
      const cells = HOUSES[h].filter(i => !st.g[i] && POP[st.c[i]] >= 2 && POP[st.c[i]] <= n);
      if (cells.length < n) continue;
      for (const cmb of combos(cells, n)) {
        let m = 0; for (const i of cmb) m |= st.c[i];
        if (POP[m] !== n) continue;
        const elim = [];
        for (const i of HOUSES[h]) if (!cmb.includes(i) && (st.c[i] & m)) for (const d of DIG[st.c[i] & m]) elim.push([i, d]);
        if (elim.length) return {t, elim, house: h, cells: cmb, digits: DIG[m]};
      }
    }
    return null;
  };
}
function hiddenSubset(n, t) {
  return st => {
    for (const h of HORDER) {
      const ds = [];
      for (let d = 1; d <= 9; d++) { const k = spots(st, h, d).length; if (k >= 2 && k <= n) ds.push(d); }
      if (ds.length < n) continue;
      for (const cmb of combos(ds, n)) {
        const cs = new Set(); for (const d of cmb) for (const i of spots(st, h, d)) cs.add(i);
        if (cs.size !== n) continue;
        let m = 0; for (const d of cmb) m |= bit(d);
        const elim = [];
        for (const i of cs) for (const d of DIG[st.c[i] & ~m]) elim.push([i, d]);
        if (elim.length) return {t, elim, house: h, cells: [...cs], digits: cmb};
      }
    }
    return null;
  };
}
function fish(n, t) {
  return st => {
    for (let d = 1; d <= 9; d++) for (const rowsFirst of [true, false]) {
      const base = [], cover = {};
      for (let k = 0; k < 9; k++) {
        const h = rowsFirst ? k : 9 + k;
        const sp = spots(st, h, d);
        if (sp.length >= 2 && sp.length <= n) { base.push(h); cover[h] = sp; }
      }
      if (base.length < n) continue;
      for (const cmb of combos(base, n)) {
        const lines = new Set(); for (const h of cmb) for (const i of cover[h]) lines.add(rowsFirst ? 9 + COL(i) : ROW(i));
        if (lines.size !== n) continue;
        const cells = cmb.flatMap(h => cover[h]);
        const elim = [];
        for (const L of lines) for (const i of HOUSES[L]) if (!cells.includes(i) && (st.c[i] & bit(d))) elim.push([i, d]);
        if (elim.length) return {t, elim, house: cmb[0], houses: cmb.concat([...lines]), cells, digits: [d]};
      }
    }
    return null;
  };
}
// strong links: houses where d has exactly two spots
function links(st, d, hs) { const a = []; for (const h of hs) { const sp = spots(st, h, d); if (sp.length === 2) a.push({h, a: sp[0], b: sp[1]}); } return a; }
function seeBoth(st, d, x, y, not) {
  const out = [];
  for (const i of PEERS[x]) if (PEERSET[y].has(i) && !not.includes(i) && (st.c[i] & bit(d))) out.push([i, d]);
  return out;
}
function skyscraper(st) {
  for (let d = 1; d <= 9; d++) for (const [hs, line] of [[[0, 1, 2, 3, 4, 5, 6, 7, 8], i => COL(i)], [[9, 10, 11, 12, 13, 14, 15, 16, 17], i => ROW(i)]]) {
    const L = links(st, d, hs);
    for (let p = 0; p < L.length; p++) for (let q = p + 1; q < L.length; q++) {
      for (const [x1, y1] of [[L[p].a, L[p].b], [L[p].b, L[p].a]]) for (const [x2, y2] of [[L[q].a, L[q].b], [L[q].b, L[q].a]]) {
        if (line(x1) !== line(x2) || line(y1) === line(y2)) continue;   // base ends share a line, tops don't
        const pat = [x1, y1, x2, y2];
        const elim = seeBoth(st, d, y1, y2, pat);
        if (elim.length) return {t: 'skyscraper', elim, house: L[p].h, houses: [L[p].h, L[q].h], cells: pat, ends: [y1, y2], digits: [d]};
      }
    }
  }
  return null;
}
function kite(st) {
  for (let d = 1; d <= 9; d++) {
    const R = links(st, d, [0, 1, 2, 3, 4, 5, 6, 7, 8]), C = links(st, d, [9, 10, 11, 12, 13, 14, 15, 16, 17]);
    for (const r of R) for (const c of C) {
      for (const [rn, rf] of [[r.a, r.b], [r.b, r.a]]) for (const [cn, cf] of [[c.a, c.b], [c.b, c.a]]) {
        if (rn === cn || rf === cf || rn === cf || rf === cn) continue;
        if (BOX(rn) !== BOX(cn)) continue;
        const pat = [rn, rf, cn, cf];
        const elim = seeBoth(st, d, rf, cf, pat);
        if (elim.length) return {t: 'kite', elim, house: r.h, houses: [r.h, c.h], cells: pat, ends: [rf, cf], digits: [d]};
      }
    }
  }
  return null;
}
function xyWing(st) {
  for (let p = 0; p < 81; p++) {
    if (POP[st.c[p]] !== 2) continue;
    const [a, b] = DIG[st.c[p]];
    const wings = PEERS[p].filter(i => POP[st.c[i]] === 2 && POP[st.c[i] & st.c[p]] === 1);
    for (const w1 of wings) for (const w2 of wings) {
      if (w1 >= w2) continue;
      const s1 = st.c[w1] & st.c[p], s2 = st.c[w2] & st.c[p];
      if (s1 === s2) continue;
      const z1 = st.c[w1] & ~st.c[p], z2 = st.c[w2] & ~st.c[p];
      if (z1 !== z2) continue;
      const z = DIG[z1][0];
      const elim = seeBoth(st, z, w1, w2, [p, w1, w2]);
      if (elim.length) return {t: 'xyWing', elim, house: null, cells: [p, w1, w2], pivot: p, ends: [w1, w2], digits: [a, b, z], z};
    }
  }
  return null;
}
function xyzWing(st) {
  for (let p = 0; p < 81; p++) {
    if (POP[st.c[p]] !== 3) continue;
    const wings = PEERS[p].filter(i => POP[st.c[i]] === 2 && (st.c[i] & ~st.c[p]) === 0);
    for (const w1 of wings) for (const w2 of wings) {
      if (w1 >= w2 || st.c[w1] === st.c[w2]) continue;
      const zm = st.c[w1] & st.c[w2]; if (POP[zm] !== 1) continue;
      const z = DIG[zm][0];
      const elim = [];
      for (const i of PEERS[p]) if (i !== w1 && i !== w2 && PEERSET[w1].has(i) && PEERSET[w2].has(i) && (st.c[i] & zm)) elim.push([i, z]);
      if (elim.length) return {t: 'xyzWing', elim, house: null, cells: [p, w1, w2], pivot: p, ends: [w1, w2], digits: DIG[st.c[p]], z};
    }
  }
  return null;
}
const FINDERS = {fullHouse, hiddenSingle, nakedSingle, pointing, claiming,
  nakedPair: nakedSubset(2, 'nakedPair'), hiddenPair: hiddenSubset(2, 'hiddenPair'),
  nakedTriple: nakedSubset(3, 'nakedTriple'), hiddenTriple: hiddenSubset(3, 'hiddenTriple'),
  xWing: fish(2, 'xWing'), nakedQuad: nakedSubset(4, 'nakedQuad'),
  skyscraper, kite, xyWing, xyzWing, swordfish: fish(3, 'swordfish')};

function nextStep(st, maxTier = 9) {
  for (const t of ORDER) { if (TECH[t].tier > maxTier) break; const s = FINDERS[t](st); if (s) return s; }
  return null;
}

// Solve with logic only. Returns steps, whether it finished, the hardest tier used, and counts per technique.
function solveLogic(g0, maxTier = 9, c0) {
  const st = {g: Int8Array.from(g0), c: c0 ? Uint16Array.from(c0) : cands(g0)};
  const steps = [], counts = {};
  let maxT = -1;
  for (let guard = 0; guard < 2000; guard++) {
    if (st.g.every(v => v)) break;
    for (let i = 0; i < 81; i++) if (!st.g[i] && !st.c[i]) return {steps, solved: false, broken: true, maxTier: maxT, counts, st};
    const s = nextStep(st, maxTier);
    if (!s) break;
    steps.push(s); counts[s.t] = (counts[s.t] || 0) + 1;
    maxT = Math.max(maxT, TECH[s.t].tier);
    apply(st, s);
  }
  return {steps, solved: st.g.every(v => v), maxTier: maxT, counts, st};
}

// ---------- brute force (uniqueness + answer) ----------
function countSolutions(g0, limit = 2, out) {
  const g = Int8Array.from(g0);
  const rows = new Uint16Array(9), cols = new Uint16Array(9), boxs = new Uint16Array(9);
  for (let i = 0; i < 81; i++) if (g[i]) { const b = bit(g[i]); if ((rows[ROW(i)] | cols[COL(i)] | boxs[BOX(i)]) & b) return 0; rows[ROW(i)] |= b; cols[COL(i)] |= b; boxs[BOX(i)] |= b; }
  let n = 0;
  (function rec() {
    let best = -1, bm = 0, bc = 10;
    for (let i = 0; i < 81; i++) if (!g[i]) {
      const m = ALL & ~(rows[ROW(i)] | cols[COL(i)] | boxs[BOX(i)]);
      const k = POP[m]; if (k < bc) { bc = k; best = i; bm = m; if (k <= 1) break; }
    }
    if (best < 0) { n++; if (out && n === 1) out.set(g); return; }
    if (!bc) return;
    const r = ROW(best), c = COL(best), b = BOX(best);
    for (const d of DIG[bm]) {
      const x = bit(d); g[best] = d; rows[r] |= x; cols[c] |= x; boxs[b] |= x;
      rec();
      g[best] = 0; rows[r] &= ~x; cols[c] &= ~x; boxs[b] &= ~x;
      if (n >= limit) return;
    }
  })();
  return n;
}
function solution(g0) { const out = new Int8Array(81); return countSolutions(g0, 1, out) ? out : null; }

// Grade: the level a puzzle belongs to (0-4) or -1 if our logic can't finish it.
function grade(g0) { const r = solveLogic(g0); return r.solved ? Math.max(0, r.maxTier) : -1; }

// ---------- hints ----------
// From the player's placements (+ eliminations taught by earlier hints), find the next real move:
// run steps until one places a number. The chain is usually one elimination step and then a single.
function hint(g0, elims) {
  const st = {g: Int8Array.from(g0), c: cands(g0)};
  for (const [i, d] of elims || []) st.c[i] &= ~bit(d);
  const chain = [];
  for (let k = 0; k < 12; k++) {
    const s = nextStep(st); if (!s) break;
    s.before = Uint16Array.from(st.c); chain.push(s); apply(st, s);
    if (s.place) break;
  }
  if (!chain.length) return null;
  let key = chain[0]; for (const s of chain) if (TECH[s.t].tier > TECH[key.t].tier) key = s;
  const last = chain[chain.length - 1];
  return {chain, key, place: last.place || null};
}

// Plain-English explanation of a step. Cells are referred to by their highlight color in the game:
// gold = the pattern, green = the answer cell, red strike = notes that get removed.
function explain(s) {
  const d = s.digits, H = s.house != null ? houseName(s.house) : '';
  const cap = x => x[0].toUpperCase() + x.slice(1);
  switch (s.t) {
    case 'fullHouse': return `${cap(H)} has one empty cell left, and only ${d[0]} is missing. The green cell is ${d[0]}.`;
    case 'hiddenSingle': return `In ${H}, ${d[0]} has only one possible spot. ${s.allFrom && s.from.length ? `The gold ${d[0]}s block every other empty cell.` : s.from && s.from.length ? `The gold ${d[0]}s, plus the ${d[0]}s just ruled out, block every other empty cell.` : 'Every other empty cell is ruled out by notes.'} The green cell is ${d[0]}.`;
    case 'nakedSingle': return `The green cell's row, column and box already use every number except ${d[0]}, so it must be ${d[0]}.`;
    case 'pointing': return `In ${houseName(s.houses[0])}, ${d[0]} can only go in the gold cells, which are all in ${houseName(s.houses[1])}. So the rest of ${houseName(s.houses[1])} can't be ${d[0]}.`;
    case 'claiming': return `In ${houseName(s.houses[0])}, ${d[0]} can only go in the gold cells, which are all in ${houseName(s.houses[1])}. So the rest of ${houseName(s.houses[1])} can't be ${d[0]}.`;
    case 'nakedPair': case 'nakedTriple': case 'nakedQuad':
      return `The ${s.cells.length} gold cells in ${H} can only be ${listOr(d)}. They use those numbers up between them, so no other cell in ${H} can be ${listOr(d)}.`;
    case 'hiddenPair': case 'hiddenTriple':
      return `In ${H}, ${listAnd(d)} can only go in the ${s.cells.length} gold cells. Those cells must hold ${listAnd(d)}, so their other notes go.`;
    case 'xWing': case 'swordfish': {
      const n = s.cells.length ? (s.t === 'xWing' ? 2 : 3) : 0;
      const base = s.houses.slice(0, n).map(houseName), cover = s.houses.slice(n).map(houseName);
      return `In ${listAnd(base)}, ${d[0]} can only go in the gold cells, and they all sit in ${listAnd(cover)}. Those ${n} lines need ${n} copies of ${d[0]} between them, which uses up ${listAnd(cover)}. No other cell there can be ${d[0]}.`;
    }
    case 'skyscraper': return `In ${houseName(s.houses[0])} and ${houseName(s.houses[1])}, ${d[0]} has exactly two spots each (gold), and one end of each lines up. One of the two other ends must be ${d[0]}, so any cell that sees both of them can't be ${d[0]}.`;
    case 'kite': return `${cap(houseName(s.houses[0]))} and ${houseName(s.houses[1])} each have exactly two spots for ${d[0]} (gold), joined through one box. One of the two far ends must be ${d[0]}, so any cell that sees both can't be ${d[0]}.`;
    case 'xyWing': return `The middle gold cell is ${d[0]} or ${d[1]}. Its wings are ${d[0]}/${s.z} and ${d[1]}/${s.z}. Whichever the middle is, one wing becomes ${s.z}, so cells that see both wings can't be ${s.z}.`;
    case 'xyzWing': return `The middle gold cell is ${listOr(d)}, and its wings each pair ${s.z} with one of the others. However it falls, one of the three gold cells is ${s.z}, so cells that see all three can't be ${s.z}.`;
  }
  return '';
}
// The "where to look" text (hint level 1)
function lookWhere(s) {
  if (s.house != null) return 'Look at ' + houseName(s.house) + '.';
  if (s.place) return 'Look at row ' + (ROW(s.place[0]) + 1) + '.';
  return 'Look around the highlighted cell.';
}

// ---------- walkthroughs ----------
// A step told the way you'd think it through, one idea per frame, each with what to show on the board.
// g = placed numbers, c = notes (candidates) just before the step.
// frame: {say, tint:[houses], rays:[houses], gold:[cells], from:[cells], blocked:[cells], same:d,
//         notes:[cells], notesDigit:d, hl:[digits], strike:[[cell,d]], answer:[cell,d], suppose:[[cell,d]]}
function walk(s, g, c) {
  const F = [], fr = o => F.push(o);
  const cap = x => x[0].toUpperCase() + x.slice(1), HN = houseName, an = x => (x === 8 ? 'an ' : 'a ') + x;
  const empties = h => HOUSES[h].filter(i => !g[i]);
  const withD = dd => { const a = []; for (let i = 0; i < 81; i++) if (!g[i] && (c[i] & bit(dd))) a.push(i); return a; };
  const d = s.digits, h = s.house, H = h != null ? HN(h) : '';
  const lineOf = (a, b) => ROW(a) === ROW(b) ? ROW(a) : COL(a) === COL(b) ? 9 + COL(a) : 18 + BOX(a);
  switch (s.t) {
    case 'fullHouse': {
      const [t, dd] = s.place, have = HOUSES[h].filter(i => g[i]);
      fr({say: `Scan for a row, column or box that's nearly full. ${cap(H)} has only one empty cell.`, tint: [h], gold: [t]});
      fr({say: `Count what's already there: ${listAnd(have.map(i => g[i]).sort())}. The one number from 1 to 9 that's missing is <b>${dd}</b>.`, tint: [h], from: have, gold: [t]});
      fr({say: `So the empty cell is ${dd}.`, tint: [h], answer: [t, dd]});
      break;
    }
    case 'hiddenSingle': {
      const [t, dd] = s.place, blocked = [], byNote = [], from = new Set(), rays = new Set();
      for (const i of empties(h)) if (i !== t) {
        const j = PEERS[i].find(j => g[j] === dd);
        if (j != null) { blocked.push(i); from.add(j); rays.add(lineOf(i, j)); } else byNote.push(i);
      }
      fr({say: `Pick one number and chase it: <b>${dd}</b>. ${cap(H)} doesn't have ${an(dd)} yet, so one of its empty cells has to be ${dd}. Here's every ${dd} already on the board.`, tint: [h], same: dd});
      if (blocked.length) fr({say: `Each ${dd} rules out its whole row, column and box. Follow those lines into ${H}: every crossed cell can't be ${dd}, because it already sees ${an(dd)}.`, tint: [h], rays: [...rays], same: dd, from: [...from], blocked});
      if (byNote.length) fr({say: `${byNote.length === 1 ? 'One more cell was' : byNote.length + ' more cells were'} ruled out by an earlier step: ${dd} was already crossed off ${byNote.length === 1 ? 'it' : 'them'}.`, tint: [h], same: dd, from: [...from], blocked: blocked.concat(byNote)});
      fr({say: `That leaves just one open cell in ${H}.`, tint: [h], same: dd, blocked: blocked.concat(byNote), gold: [t]});
      fr({say: `${cap(H)} needs ${an(dd)} somewhere, and this is the only cell it fits. It's <b>${dd}</b>.`, tint: [h], answer: [t, dd]});
      break;
    }
    case 'nakedSingle': {
      const [t, dd] = s.place, hs = [ROW(t), 9 + COL(t), 18 + BOX(t)];
      const seen = PEERS[t].filter(j => g[j]), have = [...new Set(seen.map(j => g[j]))].sort();
      const missing = []; for (let x = 1; x <= 9; x++) if (!have.includes(x)) missing.push(x);
      fr({say: `This time, look at one cell instead of one number. The gold cell sits in ${HN(hs[0])}, ${HN(hs[1])} and ${HN(hs[2])}.`, tint: hs, gold: [t]});
      fr({say: `Between them, those three already hold ${listAnd(have)}. The gold cell can't be any of those.`, tint: hs, gold: [t], from: seen});
      if (missing.length === 1) fr({say: `That's eight different numbers, so only <b>${dd}</b> is left.`, tint: hs, answer: [t, dd]});
      else {
        fr({say: `That leaves ${listOr(missing)}. Earlier steps already crossed off ${listOr(missing.filter(x => x !== dd))} here.`, tint: hs, gold: [t], notes: [t]});
        fr({say: `So only <b>${dd}</b> is left.`, tint: hs, answer: [t, dd]});
      }
      break;
    }
    case 'pointing': case 'claiming': {
      const [A, B] = s.houses, dd = d[0], sp = s.cells, P = s.t === 'pointing';
      const look = HOUSES[A].filter(i => !g[i]), both = [...new Set(look.concat(empties(B)))];
      fr({say: `Look at ${HN(A)} and ask: where can <b>${dd}</b> go in it? Here are only its ${dd} notes.`, tint: [A], notes: look, notesDigit: dd});
      fr({say: `Every spot sits inside ${HN(B)}.`, tint: [A, B], notes: look, notesDigit: dd, gold: sp});
      fr({say: P ? `The box has to put its ${dd} in one of the gold cells. You don't know which yet, but either way it lands in ${HN(B)}. A ${B < 9 ? 'row' : 'column'} only holds one ${dd}.`
                 : `The ${A < 9 ? 'row' : 'column'} has to put its ${dd} in one of the gold cells. Either way it lands in ${HN(B)}, and a box only holds one ${dd}.`,
        tint: [A, B], notes: both, notesDigit: dd, gold: sp});
      fr({say: `So the rest of ${HN(B)} can't be ${dd}. Cross those notes off.`, tint: [B], notes: both, notesDigit: dd, gold: sp, strike: s.elim});
      break;
    }
    case 'nakedPair': case 'nakedTriple': case 'nakedQuad': {
      const n = s.cells.length, nn = ['', '', 'two', 'three', 'four'][n];
      fr({say: `Look at ${H} and read the notes in its empty cells.`, tint: [h], notes: empties(h)});
      fr({say: `These ${nn} gold cells only use <b>${listAnd(d)}</b> between them.`, tint: [h], notes: empties(h), gold: s.cells, hl: d});
      if (n === 2) {
        fr({say: `So one is ${d[0]} and the other is ${d[1]}. Maybe like this…`, tint: [h], gold: s.cells, suppose: [[s.cells[0], d[0]], [s.cells[1], d[1]]]});
        fr({say: `…or like this. You don't need to know which.`, tint: [h], gold: s.cells, suppose: [[s.cells[0], d[1]], [s.cells[1], d[0]]]});
      } else fr({say: `${cap(nn)} cells, ${nn} numbers. Whatever order they end up in, these cells will use up ${listAnd(d)}.`, tint: [h], notes: empties(h), gold: s.cells, hl: d});
      fr({say: `Either way, ${listAnd(d)} are spoken for in ${H}. No other cell there can be ${listOr(d)}, so cross them off.`, tint: [h], notes: empties(h), gold: s.cells, hl: d, strike: s.elim});
      break;
    }
    case 'hiddenPair': case 'hiddenTriple': {
      const n = s.cells.length, nn = ['', '', 'two', 'three'][n];
      fr({say: `Look at ${H} and ask, for each number, where it can go.`, tint: [h], notes: empties(h)});
      fr({say: `${cap(listAnd(d))} ${n === 2 ? 'both' : 'all'} fit only in these ${nn} gold cells, nowhere else in ${H}.`, tint: [h], notes: empties(h), gold: s.cells, hl: d});
      fr({say: `${cap(H)} needs ${listAnd(d.map(x => (x === 8 ? 'an ' : 'a ') + x))}, and they only fit in these ${nn} cells. So the cells will be filled by ${listAnd(d)}. There's no room left for anything else.`, tint: [h], notes: s.cells, gold: s.cells, hl: d});
      fr({say: `Clear the other notes from the gold cells.`, tint: [h], notes: s.cells, gold: s.cells, hl: d, strike: s.elim});
      break;
    }
    case 'xWing': case 'swordfish': {
      const n = s.t === 'xWing' ? 2 : 3, dd = d[0], base = s.houses.slice(0, n), cover = s.houses.slice(n), all = withD(dd);
      const lw = base[0] < 9 ? 'rows' : 'columns', cw = base[0] < 9 ? 'columns' : 'rows';
      fr({say: `Follow one number around the board: <b>${dd}</b>. Here are only the spots where ${dd} can still go.`, notes: all, notesDigit: dd});
      fr({say: `In ${listAnd(base.map(HN))}, ${dd} has only ${n === 2 ? 'two spots each' : 'two or three spots each'}.`, tint: base, notes: all, notesDigit: dd, gold: s.cells});
      fr({say: `And all those spots line up in the same ${n === 2 ? 'two' : 'three'} ${cw}: ${listAnd(cover.map(HN))}.`, tint: base.concat(cover), notes: all, notesDigit: dd, gold: s.cells});
      if (n === 2) {
        const [a, b, x, y] = s.cells;
        fr({say: `Try it one way: if ${HN(base[0])}'s ${dd} is here, ${HN(base[1])} can't use that ${cw.slice(0, -1)}, so its ${dd} goes in the other corner.`, tint: base.concat(cover), gold: s.cells, suppose: [[a, dd], [y, dd]]});
        fr({say: `Or the other way round. Those are the only two ways it can go.`, tint: base.concat(cover), gold: s.cells, suppose: [[b, dd], [x, dd]]});
        fr({say: `Either way, ${listAnd(cover.map(HN))} each get their ${dd} from a gold cell. So the rest of those ${cw} can't be ${dd}.`, tint: cover, notes: all, notesDigit: dd, gold: s.cells, strike: s.elim});
      } else {
        fr({say: `Three ${lw} need three ${dd}s, and they can only sit in these three ${cw}, one in each. That fills each ${cw.slice(0, -1)}'s one ${dd}.`, tint: base.concat(cover), notes: all, notesDigit: dd, gold: s.cells});
        fr({say: `So the rest of ${listAnd(cover.map(HN))} can't be ${dd}.`, tint: cover, notes: all, notesDigit: dd, gold: s.cells, strike: s.elim});
      }
      break;
    }
    case 'skyscraper': case 'kite': {
      const dd = d[0], all = withD(dd), [h1, h2] = s.houses, [n1, f1, n2, f2] = s.cells, K = s.t === 'kite';
      fr({say: `Follow one number: <b>${dd}</b>. Here are only the spots where it can go.`, notes: all, notesDigit: dd});
      fr({say: `${cap(HN(h1))} and ${HN(h2)} each have exactly two spots for ${dd}. So in each one, ${dd} is in one spot or the other, never neither.`, tint: [h1, h2], notes: all, notesDigit: dd, gold: s.cells});
      fr({say: K ? `One end of each meets in the same box (outlined). They're the near ends. The other two are the far ends.`
                 : `One end of each lines up in the same ${h1 < 9 ? 'column' : 'row'} (outlined): that's the base. The other two ends are the tops.`,
        tint: [h1, h2], notes: all, notesDigit: dd, gold: [f1, f2], from: [n1, n2]});
      fr({say: K ? `Suppose the far end in ${HN(h1)} isn't ${dd}. Then ${HN(h1)}'s ${dd} is at its near end. That box can't take a second ${dd}, so ${HN(h2)} must use its far end.`
                 : `Suppose the top in ${HN(h1)} isn't ${dd}. Then ${HN(h1)}'s ${dd} sits at its base. The base line can't take a second ${dd}, so ${HN(h2)} must use its top.`,
        tint: [h1, h2], gold: [f1, f2], from: [n1, n2], suppose: [[n1, dd], [f2, dd]]});
      fr({say: `So at least one of the two ${K ? 'far ends' : 'tops'} is always ${dd}. Any cell that sees both of them can't be ${dd}. Cross it off.`, notes: all, notesDigit: dd, gold: [f1, f2], from: [n1, n2], strike: s.elim});
      break;
    }
    case 'xyWing': {
      const [p, w1, w2] = s.cells, z = s.z, [a, b] = DIG[c[p]];
      const wa = (c[w1] & bit(a)) ? w1 : w2, wb = wa === w1 ? w2 : w1;
      fr({say: `Look for cells with just two notes. The middle gold cell can only be <b>${a}</b> or <b>${b}</b>.`, notes: [p], gold: [p]});
      fr({say: `It sees two more two-note cells, its wings: one is ${[a, z].sort().join('/')}, the other ${[b, z].sort().join('/')}. They share ${z}.`, notes: [p, w1, w2], gold: [p, w1, w2], hl: [z]});
      fr({say: `If the middle is ${a}, the ${[a, z].sort().join('/')} wing can't be ${a} too, so it's ${z}.`, gold: [p, w1, w2], notes: [wb], suppose: [[p, a], [wa, z]]});
      fr({say: `If the middle is ${b}, the other wing becomes ${z}.`, gold: [p, w1, w2], notes: [wa], suppose: [[p, b], [wb, z]]});
      fr({say: `One wing is ${z} either way. Any cell that sees both wings can't be ${z}.`, notes: [p, w1, w2], gold: [p, w1, w2], hl: [z], strike: s.elim});
      break;
    }
    case 'xyzWing': {
      const [p, w1, w2] = s.cells, z = s.z, o = DIG[c[p]].filter(x => x !== z);
      const wa = (c[w1] & bit(o[0])) ? w1 : w2, wb = wa === w1 ? w2 : w1;
      fr({say: `The middle gold cell has three notes: ${listOr(DIG[c[p]])}. It sees two wings, ${[o[0], z].sort().join('/')} and ${[o[1], z].sort().join('/')}.`, notes: [p, w1, w2], gold: [p, w1, w2], hl: [z]});
      fr({say: `If the middle is ${o[0]}, the ${[o[0], z].sort().join('/')} wing can't be ${o[0]}, so it becomes ${z}.`, gold: [p, w1, w2], suppose: [[p, o[0]], [wa, z]]});
      fr({say: `If it's ${o[1]}, the other wing becomes ${z}.`, gold: [p, w1, w2], suppose: [[p, o[1]], [wb, z]]});
      fr({say: `And if it's ${z}, the middle itself is ${z}.`, gold: [p, w1, w2], suppose: [[p, z]]});
      fr({say: `So one of the three gold cells is always ${z}. Any cell that sees all three can't be ${z}.`, notes: [p, w1, w2], gold: [p, w1, w2], hl: [z], strike: s.elim});
      break;
    }
  }
  return F;
}

// ---------- puzzle making (node tool and dev use) ----------
function rng(seed) { let x = seed >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
function fullGrid(rand) {
  const g = new Int8Array(81);
  (function rec(i) {
    if (i === 81) return true;
    let m = ALL; for (const j of PEERS[i]) if (g[j]) m &= ~bit(g[j]);
    const ds = DIG[m].slice(); for (let k = ds.length - 1; k > 0; k--) { const r = (rand() * (k + 1)) | 0; [ds[k], ds[r]] = [ds[r], ds[k]]; }
    for (const d of ds) { g[i] = d; if (rec(i + 1)) return true; }
    g[i] = 0; return false;
  })(0);
  return g;
}

const API = {ROW, COL, BOX, HOUSES, PEERS, PEERSET, sees, bit, POP, DIG, ALL, TECH, ORDER, LEVELS, houseName,
  parse, str, cands, place, apply, nextStep, solveLogic, countSolutions, solution, grade, hint, explain, lookWhere, walk, rng, fullGrid, combos};
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.SD = API;
})(typeof window !== 'undefined' ? window : this);
