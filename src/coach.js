/* The coach: picks the move a person would spot most easily and explains how they'd think of looking there.
   Runs on top of solver.js (window.SD / module.exports).
   - SD.singles(st)      every placeable number right now, scored by how easy it is to SEE (not solver order)
   - SD.coach(g, elims)  the next hint: {steps:[...], more} = only the steps the next placement really needs
   - SD.tell(steps, g, elims) → frames, one idea each, going number → area → what blocks it → answer
   - SD.HABITS / SD.habitExamples: the "Solve in your head" lessons
   By-eye rule: anything a player can do by scanning is explained with lines and crosses, never with pencil notes.
   Only pairs and up show notes, and they say how many cells to mark. */
(function (root) {
const SD = typeof module !== 'undefined' && module.exports ? require('./solver.js') : root.SD;
const {ROW, COL, BOX, HOUSES, PEERS, bit, POP, DIG, houseName: HN, TECH} = SD;
const solverWalk = SD.walk;
const cap = x => x[0].toUpperCase() + x.slice(1);
const an = x => (x === 8 ? 'an ' : 'a ') + x;
const and = a => a.length < 2 ? String(a[0]) : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const or = a => a.length < 2 ? String(a[0]) : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1];
const W = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const kind = h => h < 9 ? 'row' : h < 18 ? 'column' : 'box';
const uniq = a => [...new Set(a)];
const isare = n => n === 1 ? 'is' : 'are';
// "rows 4 and 6", "row 2 and column 7"
function names(hs) {
  hs = uniq(hs).sort((a, b) => a - b);
  const num = h => h < 9 ? h + 1 : h < 18 ? h - 8 : h - 17, out = [];
  for (const k of ['row', 'column', 'box']) { const a = hs.filter(h => kind(h) === k); if (a.length) out.push((a.length > 1 ? (k === 'box' ? 'boxes' : k + 's') : k) + ' ' + and(a.map(num))); }
  return and(out);
}
const placed = (g, d) => { const a = []; for (let i = 0; i < 81; i++) if (g[i] === d) a.push(i); return a; };
const empties = (g, h) => HOUSES[h].filter(i => !g[i]);
const missing = (g, h) => { let m = 511; for (const i of HOUSES[h]) if (g[i]) m &= ~bit(g[i]); return DIG[m]; };

// Where can d go in house h, just by looking? open = still possible, blocked = sees a d,
// noted = only ruled out by an earlier deduction.
function eye(g, c, h, d) {
  const o = {open: [], blocked: [], noted: [], from: [], rays: []};
  for (const i of empties(g, h)) {
    if (c[i] & bit(d)) { o.open.push(i); continue; }
    const hs = [ROW(i), 9 + COL(i), 18 + BOX(i)].filter(x => x !== h);
    let hit = -1, at = -1;
    for (const x of hs) { const j = HOUSES[x].find(j => g[j] === d); if (j != null) { hit = j; at = x; break; } }
    if (hit < 0) o.noted.push(i); else { o.blocked.push(i); o.from.push(hit); o.rays.push(at); }
  }
  o.from = uniq(o.from); o.rays = uniq(o.rays);
  return o;
}
// Two boxes in the same strip already have d, so the third box's d is down to one line.
function band(g, h, d) {
  if (h < 18) return null;
  const b = h - 18, r = (b / 3) | 0, k = b % 3;
  for (const [boxes, line] of [[[0, 1, 2].map(x => r * 3 + x), i => ROW(i)], [[0, 1, 2].map(x => x * 3 + k), i => 9 + COL(i)]]) {
    const src = boxes.filter(x => x !== b).map(x => HOUSES[18 + x].find(i => g[i] === d));
    if (src.some(i => i == null)) continue;
    const used = src.map(line), left = uniq(HOUSES[h].map(line)).find(x => !used.includes(x));
    return {src, used, left, boxes: boxes.filter(x => x !== b).map(x => 18 + x)};
  }
  return null;
}
// How would you come across this number? Sets s.k (the habit) and s.score (higher = easier to see).
function classify(s, g, c) {
  const d = s.place[1], n = placed(g, d).length;
  if (s.t === 'fullHouse') { s.k = 'last'; s.score = 100; return s; }
  if (s.t === 'nakedSingle') {
    const seen = uniq(PEERS[s.place[0]].map(j => g[j]).filter(Boolean)).length;
    s.k = 'cell'; s.score = 30 - (seen < 8 ? 40 : 0); return s;
  }
  const h = s.house, e = eye(g, c, h, d), gaps = empties(g, h).length;
  if (band(g, h, d)) { s.k = 'band'; s.score = 80 + n; }
  else if (gaps <= 3) { s.k = 'gap'; s.score = 84 - 4 * gaps; }
  else if (h >= 18 && n >= 5) { s.k = 'count'; s.score = 70 + n; }
  else if (h >= 18) { s.k = 'cross'; s.score = 55 + n; }
  else { s.k = 'line'; s.score = 40 + n - gaps; }
  s.score -= 45 * Math.min(1, e.noted.length);
  return s;
}
function singles(st) {
  const best = {}, add = s => { classify(s, st.g, st.c); const o = best[s.place[0]]; if (!o || s.score > o.score) best[s.place[0]] = s; };
  for (let h = 0; h < 27; h++) {
    const em = empties(st.g, h), ms = missing(st.g, h);
    if (em.length === 1 && ms.length === 1) { add({t: 'fullHouse', place: [em[0], ms[0]], house: h, cells: [], digits: [ms[0]]}); continue; }
    for (const d of ms) { const sp = em.filter(i => st.c[i] & bit(d)); if (sp.length === 1) add({t: 'hiddenSingle', place: [sp[0], d], house: h, cells: [], digits: [d]}); }
  }
  for (let i = 0; i < 81; i++) if (!st.g[i] && POP[st.c[i]] === 1) add({t: 'nakedSingle', place: [i, DIG[st.c[i]][0]], house: null, cells: [], digits: DIG[st.c[i]]});
  return Object.values(best).sort((a, b) => b.score - a.score);
}

// Does step s lean on any of the notes r removed?
function leansOn(s, r) {
  const hs = s.houses || (s.house != null ? [s.house] : []);
  const zone = new Set(s.cells); for (const h of hs) for (const i of HOUSES[h]) zone.add(i);
  if (s.place) zone.add(s.place[0]);
  const one = s.digits.length === 1 && s.t !== 'nakedSingle';
  return r.elim.some(([i, d]) => zone.has(i) && (!one || d === s.digits[0]));
}
function stateOf(g, elims) { const st = {g: Int8Array.from(g), c: SD.cands(g)}; for (const [i, d] of elims || []) st.c[i] &= ~bit(d); return st; }
function coach(g, elims) {
  const st = stateOf(g, elims), chain = [];
  for (let k = 0; k < 40; k++) {
    const s = singles(st)[0] || SD.nextStep(st);
    if (!s) break;
    chain.push(s); if (s.place) break;
    SD.apply(st, s);
  }
  if (!chain.length) return null;
  // keep only what the last step needs, directly or through another step
  const need = new Set([chain.length - 1]);
  for (let k = chain.length - 1; k >= 0; k--) if (need.has(k)) for (let j = 0; j < k; j++) if (chain[j].elim && leansOn(chain[k], chain[j])) need.add(j);
  const kept = chain.filter((_, k) => need.has(k));
  return kept.length <= 2 ? {steps: kept, more: 0} : {steps: kept.slice(0, 1), more: kept.length - 1};
}
// Short reason for an elimination, reused later ("remember, ...")
function reason(s) {
  const d = s.digits, H = s.house != null ? HN(s.house) : '';
  if (s.t === 'pointing' || s.t === 'claiming') return `${HN(s.houses[0])}'s ${d[0]} has to be in ${HN(s.houses[1])}, even though you don't know which cell yet`;
  if (/^naked/.test(s.t)) return `${W[s.cells.length]} cells in ${H} are taken up by ${and(d)}`;
  if (/^hidden/.test(s.t)) return `${W[s.cells.length]} cells in ${H} are saved for ${and(d)}`;
  return `the ${TECH[s.t].name} showed ${s.z || d[0]} can't go here`;
}
// what gets remembered in the saved game: [cell, digit, reason, pattern cells]
const memo = s => s.elim.map(([i, d]) => [i, d, reason(s), s.t === 'pointing' || s.t === 'claiming' ? s.cells : []]);

// "The 4s in rows 4 and 6 rule out these cells."
function blockText(g, d, e) {
  const lines = e.rays.filter(r => r < 18), boxes = e.rays.filter(r => r >= 18), a = [];
  const many = n => n === 1 ? 'one cell' : W[n] + ' cells';
  if (lines.length) a.push(`the ${d}${lines.length > 1 ? 's' : ''} in ${names(lines)}`);
  if (boxes.length) a.push(`the ${d}${boxes.length > 1 ? 's' : ''} in ${names(boxes)}`);
  const pl = lines.length + boxes.length > 1;
  return `${cap(and(a))} rule${pl ? '' : 's'} out ${many(e.blocked.length)}.`;
}
function whyFrames(noted, d, why) {
  const by = new Map();
  for (const i of noted) { const w = why && why.get(i * 10 + d), k = w ? w[2] : ''; if (!by.has(k)) by.set(k, {cells: [], src: w ? w[3] : []}); by.get(k).cells.push(i); }
  return by;
}

function tellPlace(s, g, c, why, after) {
  const F = [], fr = o => F.push(o);
  const [t, d] = s.place, h = s.house, H = h != null ? HN(h) : '', on = placed(g, d), n = on.length;
  if (!s.k) classify(s, g, c);
  if (s.k === 'last') {
    const have = HOUSES[h].filter(i => g[i]).map(i => g[i]).sort();
    fr({say: `Free number! One row, column or box is down to its last empty cell. Look for these before anything else.`});
    fr({say: `It's ${H}. Count up from 1 and see which number you don't find.`, tint: [h], gold: [t]});
    fr({say: `It has ${and(have)}, so it's missing <b>${d}</b>.`, tint: [h], answer: [t, d], tip: 'Each number you place can create another one of these. Glance at its row, column and box before moving on.'});
    return F;
  }
  if (s.k === 'cell') {
    const hs = [ROW(t), 9 + COL(t), 18 + BOX(t)], seen = PEERS[t].filter(j => g[j]), have = uniq(seen.map(j => g[j])).sort();
    const left = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(x => !have.includes(x)), got = new Set(), parts = [];
    for (const x of hs) { const a = uniq(HOUSES[x].map(i => g[i]).filter(v => v && !got.has(v))).sort(); a.forEach(v => got.add(v)); if (a.length) parts.push(`${HN(x)} ${parts.length ? 'adds' : 'has'} ${and(a)}`); }
    fr({say: `${after ? 'Now' : 'Chasing numbers won\'t show this one easily, so'} switch to cells. Look for an empty cell where a busy row, column and box all cross.`});
    fr({say: `Try this one, where ${HN(hs[0])}, ${HN(hs[1])} and ${HN(hs[2])} meet. Count up from 1 and skip every number it can see.`, tint: hs, gold: [t]});
    fr({say: `${cap(and(parts))}. That leaves ${or(left)}.`, tint: hs, gold: [t], from: seen});
    const by = new Map(); for (const x of left) if (x !== d) { const w = why && why.get(t * 10 + x), k = w ? w[2] : 'an earlier step ruled that out'; if (!by.has(k)) by.set(k, {ds: [], mb: []}); const o = by.get(k); o.ds.push(x); if (w && w[3]) o.mb.push(...w[3].map(i => [i, x])); }
    for (const [k, o] of by) fr({say: `It isn't ${or(o.ds)}: ${k}.`, tint: hs, gold: [t], maybe: o.mb});
    fr({say: `Only one number fits, so it's <b>${d}</b>.`, tint: hs, answer: [t, d], tip: 'Best places to try this: cells in the busiest rows, columns and boxes.'});
    return F;
  }
  const e = eye(g, c, h, d), B = s.k === 'band' ? band(g, h, d) : null, K = kind(h);
  let done = [], rest = e, tip;
  const Now = after ? `Now chase the <b>${d}</b>s${after === d ? ' again' : ''}, using what you just worked out.` : '';
  if (B) {
    fr({say: `${Now || `Chase the <b>${d}</b>s.`} Two boxes side by side${B.left < 9 ? '' : ' (one above the other counts too)'} already have theirs, and that nearly gives you the third.`, same: d});
    done = empties(g, h).filter(i => B.used.includes(B.left < 9 ? ROW(i) : 9 + COL(i)));
    fr({say: `${cap(names(B.boxes))} have their ${d}s in ${names(B.used)}. ${cap(H)} can't use those again, so its ${d} must be in ${HN(B.left)}.`, tint: [h], rays: B.used, same: d, from: B.src, blocked: done});
    const line = HOUSES[h].filter(i => HOUSES[B.left].includes(i)), full = line.filter(i => g[i]).length;
    const left = line.filter(i => !g[i] && i !== t);
    const vis = left.filter(i => e.blocked.includes(i));
    rest = {blocked: vis, noted: left.filter(i => e.noted.includes(i)), from: [], rays: []};
    for (const i of vis) { const x = B.left < 9 ? 9 + COL(i) : ROW(i); const j = HOUSES[x].find(j => g[j] === d); if (j != null) { rest.from.push(j); rest.rays.push(x); } }
    rest.from = uniq(rest.from); rest.rays = uniq(rest.rays);
    if (!left.length) fr({say: `${full === 2 ? 'Two of the three cells there are already filled' : 'Look at the three cells there'}, so only one is open.`, tint: [h], rays: [B.left], same: d, blocked: done, gold: [t]});
    tip = 'Slide your eye along each strip of three boxes, number by number. Two out of three is your cue.';
  } else if (s.k === 'gap') {
    const ms = missing(g, h);
    fr({say: `${Now || `Take a break from chasing numbers and look for a row, column or box that's nearly full.`} ${after ? `This time through a nearly full ${K}.` : `One has just ${W[ms.length]} gaps.`}`, same: after ? d : 0});
    fr({say: `It's ${H}, and it's missing ${and(ms)}. Take them one at a time. Where could the <b>${d}</b> go?`, tint: [h], gold: empties(g, h)});
    tip = `With only ${W[ms.length]} gaps you can hold all the missing numbers in your head. Try each one against each gap.`;
  } else if (s.k === 'count') {
    const need = []; for (let b = 18; b < 27; b++) if (!HOUSES[b].some(i => g[i] === d)) need.push(b);
    fr({say: `${Now || `Chase the <b>${d}</b>s.`} There are already ${W[n]} on the board, so ${need.length === 1 ? 'only one box still needs' : `only ${W[need.length]} boxes still need`} one.`, same: d});
    fr({say: need.length > 1 ? `${cap(names(need))} are missing it. Picture a line running out from every ${d}, along its row and column. Which of these boxes gets squeezed the most?` : `It's ${H}. Picture a line running out from every ${d}, along its row and column.`, tint: need, same: d});
    if (need.length > 1) fr({say: `${cap(H)} does.`, tint: [h], same: d});
    tip = 'Start with whichever number is on the board most. The more there are, the fewer places are left.';
  } else {
    fr({say: `${Now || `Chase the <b>${d}</b>s.`} ${n ? `There ${n === 1 ? 'is one' : `are ${W[n]}`} on the board. ` : ''}Picture a line running out from each one, along its row and column.${s.k === 'line' ? ` This time look for a ${K} that gets squeezed, not a box.` : ' One box gets squeezed down to a single cell.'}`, same: d});
    fr({say: `Look at ${H}. It still needs ${an(d)}. How many of its empty cells do those lines miss?`, tint: [h], same: d});
    tip = s.k === 'line' ? `When the boxes give you nothing for a number, run the same check along the rows and columns.` : 'You only need the lines that cross the box you\'re looking at. Ignore the rest of the board.';
  }
  if (rest.blocked.length) {
    fr({say: `${blockText(g, d, rest)}`, tint: [h], rays: rest.rays, same: d, from: rest.from, blocked: done.concat(rest.blocked)});
    done = done.concat(rest.blocked);
  }
  for (const [w, o] of whyFrames(rest.noted, d, why)) {
    done = done.concat(o.cells);
    fr({say: w ? `Remember, ${w}. That rules out ${o.cells.length === 1 ? 'this cell' : `these ${W[o.cells.length]} cells`} too.` : `An earlier step ruled out ${o.cells.length === 1 ? 'one more cell' : W[o.cells.length] + ' more cells'}.`,
      tint: [h], same: d, blocked: done, maybe: o.src.map(i => [i, d])});
  }
  fr({say: `${cap(H)} needs ${an(d)}, and this is the only cell left for it. It's <b>${d}</b>.`, tint: [h], blocked: done, answer: [t, d], tip});
  return F;
}

function tellElim(s, g, c, why, after) {
  const F = [], fr = o => F.push(o), h = s.house, H = h != null ? HN(h) : '', d = s.digits;
  const lead = after ? 'One more piece is needed.' : 'No number can be placed by plain scanning right now.';
  const extra = (e, x) => { const out = []; for (const [w] of whyFrames(e.noted, x, why)) out.push(w ? `Also, ${w}.` : 'An earlier step ruled out the rest.'); return out.length ? ' ' + out.join(' ') : ''; };
  if (s.t === 'pointing' || s.t === 'claiming') {
    const [A, B] = s.houses, x = d[0], e = eye(g, c, A, x), out = e.blocked.concat(e.noted), mb = s.cells.map(i => [i, x]);
    fr({say: `${lead} But you can still learn something from the <b>${x}</b>s. You're looking for a ${s.t === 'pointing' ? 'box where the ' + x + ' is stuck in one row or column' : 'row or column where the ' + x + ' is stuck inside one box'}.`, same: x});
    fr({say: `Look at ${HN(A)}, which still needs ${an(x)}. Which of its empty cells can take one?`, tint: [A], same: x});
    fr({say: `${e.blocked.length ? blockText(g, x, e) : ''}${extra(e, x)} That leaves ${W[s.cells.length]} spots, and ${s.cells.length === 2 ? 'both' : 'all ' + W[s.cells.length]} are in ${HN(B)}.`.trim(), tint: [A], rays: e.rays, same: x, from: e.from, blocked: out, maybe: mb});
    fr({say: `You don't know which one it is, and you don't need to. ${cap(HN(A))}'s ${x} is somewhere in ${HN(B)}, so ${HN(B)} is used up. Nothing else in it can be ${x}.`, tint: [B], same: x, maybe: mb, blocked: s.elim.map(z => z[0]), tip: 'Treat those cells as one placed number: it sends out a line, just like a real one. No notes needed.'});
    return F;
  }
  if (s.t === 'nakedPair') {
    const ms = missing(g, h), [a, b] = s.cells;
    fr({say: `${lead} This is where a few notes help, and you only need to mark <b>two cells</b>. You're looking for two cells that are both down to the same two numbers.`});
    fr({say: `Look at ${H}. It's missing ${and(ms)}. Try those numbers against each empty cell. Which cells can only take two of them?`, tint: [h]});
    [a, b].forEach((i, k) => {
      const seen = PEERS[i].filter(j => g[j] && ms.includes(g[j])), sd = uniq(seen.map(j => g[j])).sort();
      const other = ms.filter(x => !sd.includes(x) && !d.includes(x)), ws = uniq(other.map(x => { const w = why && why.get(i * 10 + x); return w ? w[2] : 'an earlier step ruled out ' + x; }));
      fr({say: `${k ? 'This one' : 'This cell'} ${sd.length ? `already sees ${and(sd)}` : 'is short on options'}${ws.length ? `${sd.length ? ', and' : ':'} ${ws.join(', and ')}` : ''}. That leaves ${k ? 'the same two, ' : ''}<b>${or(d)}</b>.${k ? '' : ' Note them.'}`, tint: [h], gold: k ? [a, b] : [a], notes: k ? [a, b] : [a], from: seen});
    });
    fr({say: `So one is ${d[0]} and the other is ${d[1]}. Maybe like this…`, tint: [h], suppose: [[a, d[0]], [b, d[1]]]});
    fr({say: `…or like this. Either way, both numbers are used up.`, tint: [h], suppose: [[a, d[1]], [b, d[0]]]});
    fr({say: `So no other cell in ${H} can be ${or(d)}.`, tint: [h], gold: s.cells, notes: s.cells.concat(uniq(s.elim.map(z => z[0]))), hl: d, strike: s.elim, tip: 'Only write a note when a cell is down to two numbers. That keeps the board clean and makes pairs jump out.'});
    return F;
  }
  if (s.t === 'hiddenPair') {
    fr({say: `${lead} Keep chasing numbers, but now look for <b>two numbers stuck in the same two cells</b>. Those two cells are all you need to note.`});
    fr({say: `Look at ${H}. It's missing ${and(missing(g, h))}. Chase each one into it and see which have only two spots.`, tint: [h]});
    d.forEach((x, k) => { const e = eye(g, c, h, x); fr({say: `${k ? 'Now' : 'Take'} the <b>${x}</b>. ${e.blocked.length ? blockText(g, x, e) : ''}${extra(e, x)} ${k ? 'It\'s left with the same two cells.' : 'That leaves two spots.'}`.replace('  ', ' '), tint: [h], rays: e.rays, same: x, from: e.from, blocked: e.blocked.concat(e.noted), maybe: s.cells.map(i => [i, x])}); });
    fr({say: `Two numbers, two cells: they fill them completely. Nothing else can go in either one.`, tint: [h], gold: s.cells, notes: s.cells, hl: d, strike: s.elim, tip: 'When two numbers land on the same two cells, write just those two in. Everything else there is gone.'});
    return F;
  }
  const n = s.cells.length, need = `Scanning has run out, so this is a move for notes. You only need to track <b>${s.digits.length === 1 ? 'one number' : (W[n] || n) + ' cells'}</b>, not the whole board.`;
  const T = TECH[s.t];
  fr({say: `${after ? 'One more piece is needed.' : need} Look for ${/^[AEIOUX]/.test(T.name) ? 'an' : 'a'} <b>${T.name}</b>: ${T.short[0].toLowerCase() + T.short.slice(1)}`});
  return F.concat(solverWalk(s, g, c));
}
// The frames for a hint or a lesson. elims = what earlier hints already taught.
function tell(steps, g, elims, c0) {
  const st = c0 ? {g: Int8Array.from(g), c: Uint16Array.from(c0)} : stateOf(g, elims), F = [], why = new Map();
  for (const e of elims || []) if (e[2]) why.set(e[0] * 10 + e[1], e);
  steps.forEach((s, k) => {
    const before = Uint16Array.from(st.c);
    for (const f of (s.place ? tellPlace : tellElim)(s, st.g, before, why, k > 0 && (steps[k - 1].z || steps[k - 1].digits.length === 1 && steps[k - 1].digits[0] || -1))) F.push(Object.assign({t: s.t, before}, f));
    if (s.elim) for (const e of memo(s)) why.set(e[0] * 10 + e[1], e);
    SD.apply(st, s);
  });
  return F;
}
// Lessons call walk() for one technique on a saved position.
const walk = (s, g, c) => tell([s], g, null, c);

// ---------- which puzzles need notes ----------
const BYEYE = ['fullHouse', 'hiddenSingle', 'nakedSingle', 'pointing', 'claiming'];
function notesNeeded(counts) {
  const x = Object.keys(counts).filter(t => !BYEYE.includes(t));
  return !x.length ? 'No notes needed' : x.every(t => t === 'nakedPair' || t === 'hiddenPair') ? 'A few notes help' : 'Needs some notes';
}

// ---------- "Solve in your head" lessons ----------
const HABITS = {
  hRoutine: {name: 'The scanning routine', short: 'What to look at, and in what order.', list: [
    ['Free numbers', 'Any row, column or box with one gap. Fill it.'],
    ['The busiest number', 'Find the number that\'s on the board most and chase it through the boxes that don\'t have it. Then the next busiest.'],
    ['Two out of three', 'Along each strip of three boxes, look for a number that two of them have.'],
    ['Nearly full lines', 'When numbers dry up, switch to rows, columns and boxes with two or three gaps.'],
    ['Look again', 'Every number you place changes its row, column and box. Check those first, before going back to your list.'],
    ['Stuck on a line', 'Still nothing? Look for a number with two spots in a box, both on the same line. That line is used up.'],
    ['Now a note or two', 'Only mark cells that are down to two numbers. On Gentle, Easy and most Mediums you\'ll never get this far.']]},
  hCount: {name: 'Start with the busy number', k: 'count', short: 'The more of a number there is, the easier the rest are to find.',
    look: 'Glance over the board for the number you see most. With five or six of them placed, only three or four boxes still need one, and lines are already closing in on those boxes.',
    why: 'Every copy blocks a whole row and a whole column. Six copies block six of each, so there\'s hardly anywhere left.'},
  hBand: {name: 'Two out of three', k: 'band', short: 'If two boxes in a strip have a number, the third is nearly solved.',
    look: 'Take three boxes side by side (or stacked). If two of them have a 4, those 4s use up two of the three rows. The third box\'s 4 has to be in the row that\'s left: three cells at most, and some are usually filled.',
    why: 'Each row holds one 4, and three boxes share the same three rows. So the three 4s each take a different row.'},
  hGap: {name: 'Nearly full lines', k: 'gap', short: 'With two or three gaps, just ask where each missing number fits.',
    look: 'Find a row, column or box with two or three gaps. Name the missing numbers out loud. For each one, check the gaps: can it see that number already? If all but one gap can, you\'ve got it.',
    why: 'Two or three numbers are easy to hold in your head, so you can test every combination without writing anything.'},
  hEither: {name: 'Either cell will do', k: 'either', short: 'A number can block a line before you know exactly where it goes.',
    look: 'When a number has two spots in a box and both are in the same row, picture the number smeared across both. That row is used up, so follow it into the next box like any other line.',
    why: 'One of the two cells has to be the number. Whichever it is, the row has its copy.'},
};
const cache = {};
function habitExamples(key, levels, want = 4) {
  if (cache[key]) return cache[key];
  const k = HABITS[key].k, out = []; if (!k) return cache[key] = out;
  const bank = levels[k === 'either' ? 2 : 1];
  for (let q = 0; q < bank.length && out.length < want; q++) {
    const g = SD.parse(bank[q]);
    for (let n = 0; n < 60; n++) {
      const st = stateOf(g), all = singles(st);
      if (k === 'either') {
        if (!all.length) {
          const h = coach(g, []);
          const x = h && h.steps.length === 2 && h.steps[0].t === 'pointing' && h.steps[1].t === 'hiddenSingle' && eye(g, st.c, h.steps[0].houses[0], h.steps[0].digits[0]).noted.length === 0;
          if (x) { const c = Uint16Array.from(st.c); for (const [i, d] of h.steps[0].elim) c[i] &= ~bit(d); out.push({g: Int8Array.from(g), c, steps: h.steps, step: h.steps[1]}); }
          break;
        }
      } else if (n > 2) {
        const s = all.find(s => s.k === k && s.score > 50);
        if (s && empties(g, s.house).length > (k === 'gap' ? 1 : 2)) { out.push({g: Int8Array.from(g), c: st.c, steps: [s], step: s}); break; }
      }
      if (!all.length) break;
      g[all[0].place[0]] = all[0].place[1];
    }
  }
  return cache[key] = out;
}
Object.assign(SD, {coach, singles, tell, walk, memo, notesNeeded, HABITS, habitExamples, eye});
if (typeof module !== 'undefined' && module.exports) module.exports = SD;
})(typeof window !== 'undefined' ? window : this);
