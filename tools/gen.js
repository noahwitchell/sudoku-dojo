// Builds the graded puzzle bank: src/puzzles.json
//   node tools/gen.js [perLevel=240] [seed=1]
// For each level we dig clues out of a random full grid (in 180°-symmetric pairs) and only keep a removal if
// the puzzle still has one answer AND our human-style solver can still finish it without anything harder
// than the level allows. A puzzle is kept only if it actually needs that level's techniques, and not too many
// of them (so a Medium gives you a little push, not a fight). Lesson examples are collected along the way.
const SD = require('../src/solver.js');
const fs = require('fs');
const PER = +(process.argv[2] || 240), SEED = +(process.argv[3] || 1);
const rand = SD.rng(SEED);

// per level: max tier allowed, fewest givens, and how many "level" steps a puzzle may need
const SPEC = [
  {tier: 0, floor: 38, min: 0, max: 99},     // gentle: hidden singles, lots of givens
  {tier: 1, floor: 30, min: 0, max: 99},     // easy: singles only, fewer givens
  {tier: 2, floor: 26, min: 1, max: 4},
  {tier: 3, floor: 24, min: 1, max: 4},
  {tier: 4, floor: 22, min: 1, max: 5},
];
function shuffle(a) { for (let k = a.length - 1; k > 0; k--) { const r = (rand() * (k + 1)) | 0; [a[k], a[r]] = [a[r], a[k]]; } return a; }

function dig(L) {
  const sp = SPEC[L];
  const sol = SD.fullGrid(rand);
  const g = Int8Array.from(sol);
  let givens = 81;
  const pairs = []; for (let i = 0; i <= 40; i++) pairs.push(i);
  for (const i of shuffle(pairs)) {
    const j = 80 - i, n = i === j ? 1 : 2;
    if (givens - n < sp.floor) continue;
    const a = g[i], b = g[j];
    g[i] = 0; g[j] = 0;
    let ok = SD.countSolutions(g, 2) === 1;
    if (ok) { const r = SD.solveLogic(g, sp.tier); ok = r.solved; }
    if (ok) givens -= n; else { g[i] = a; g[j] = b; }
  }
  const r = SD.solveLogic(g);
  if (r.maxTier !== sp.tier && !(L <= 1 && r.maxTier <= sp.tier)) return null;
  const hard = r.steps.filter(s => SD.TECH[s.t].tier === sp.tier).length;
  if (L > 1 && (hard < sp.min || hard > sp.max)) return null;
  return {p: SD.str(g), givens, hard, r};
}

// lesson examples: positions where a technique is the next step (state before the step)
const EX = {}; for (const t of SD.ORDER) EX[t] = [];
function collect(p) {
  const st = {g: SD.parse(p), c: SD.cands(SD.parse(p))};
  for (let k = 0; k < 200; k++) {
    const s = SD.nextStep(st); if (!s) break;
    if (EX[s.t].length < 4 && (s.t !== 'hiddenSingle' || k > 4) && (s.t !== 'fullHouse' || k > 10)) {
      const used = EX[s.t].some(e => e.p === p);
      if (!used) EX[s.t].push({p, g: SD.str(st.g), c: Array.from(st.c, m => m.toString(32).padStart(2, '0')).join('')});
    }
    SD.apply(st, s);
  }
}

const out = {levels: [], examples: EX};
const t0 = Date.now();
for (let L = 0; L < 5; L++) {
  const seen = new Set(), list = [];
  let tries = 0;
  while (list.length < PER && tries < PER * 400) {
    tries++;
    const r = dig(L); if (!r || seen.has(r.p)) continue;
    seen.add(r.p); list.push(r.p);
    collect(r.p);
  }
  out.levels.push(list);
  console.log(SD.LEVELS[L].name, list.length, 'puzzles from', tries, 'tries', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}
// extra digging only to find lesson examples for the rare techniques (these puzzles aren't kept)
for (let k = 0; k < 4000 && SD.ORDER.some(t => EX[t].length < 2); k++) {
  const sol = SD.fullGrid(rand), g = Int8Array.from(sol);
  for (const i of shuffle([...Array(41).keys()])) { const a = g[i], b = g[80 - i]; g[i] = g[80 - i] = 0; if (SD.countSolutions(g, 2) !== 1 || !SD.solveLogic(g).solved) { g[i] = a; g[80 - i] = b; } }
  collect(SD.str(g));
}
for (const t of SD.ORDER) if (EX[t].length < 2) console.log('few examples for', t, EX[t].length);
fs.writeFileSync(__dirname + '/../src/puzzles.json', JSON.stringify(out));
console.log('wrote src/puzzles.json', fs.statSync(__dirname + '/../src/puzzles.json').size, 'bytes');
