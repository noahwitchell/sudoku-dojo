'use strict';
// Sudoku Dojo app. SD (solver.js) is inlined before this file; DATA is the graded puzzle bank from tools/gen.js.
const DATA = /*@DATA@*/null;
const NAME = '__NAME__';
const KEY = 'sudokudojo-v1';
const $app = document.getElementById('app');
const LV = SD.LEVELS;

// ---------- storage ----------
let S = load();
function load() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
  s = s || {};
  s.settings = Object.assign({input: 'cell', mistakes: 'check', timer: true, autoClean: true, spots: false, fillBtn: true}, s.settings);
  s.stats = s.stats || {};
  for (const l of LV) s.stats[l.key] = Object.assign({solved: 0, time: 0, best: 0, clean: 0}, s.stats[l.key]);
  s.done = s.done || {}; for (const l of LV) s.done[l.key] = s.done[l.key] || [];
  s.learned = s.learned || {};
  s.cur = s.cur || null;
  return s;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

// ---------- theme ----------
const SYS_DARK = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => S.settings.theme ? S.settings.theme === 'dark' : SYS_DARK.matches;
function applyTheme() {
  const dark = isDark();
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  let m = document.querySelector('meta[name="theme-color"]');
  if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
  m.content = dark ? '#1a1c1e' : '#f6f1e8';
}
function toggleTheme() { S.settings.theme = isDark() ? 'light' : 'dark'; save(); applyTheme(); render(); }
SYS_DARK.addEventListener && SYS_DARK.addEventListener('change', () => { if (!S.settings.theme) { applyTheme(); render(); } });
applyTheme();

// ---------- icons ----------
const I = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/></svg>',
  erase: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9 20h11M4.5 14.5l9-9a2 2 0 012.8 0l2.2 2.2a2 2 0 010 2.8L11 18H8l-3.5-3.5z"/><path d="M8.5 10.5l5 5"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 20l1-5L15.5 4.5a2.1 2.1 0 013 3L8 18l-4 2z"/><path d="M13.5 6.5l4 4"/></svg>',
  fill: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M8 8h.01M12 8h.01M16 8h.01M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01" stroke-width="3"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0012 3z"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

// ---------- ui state (not saved) ----------
const U = {view: 'home', sel: -1, focus: 0, pencil: false, hint: null, sheet: null, lesson: null, toast: null, okCell: -1, demo: null};
let SOL = null, GRADE = null;           // solution + logic summary of the current puzzle

// ---------- game state helpers ----------
const G = () => S.cur;
const given = i => G().p[i] !== '.';
function startPuzzle(L) {
  const key = LV[L].key, list = DATA.levels[L];
  const done = new Set(S.done[key]);
  let open = []; for (let k = 0; k < list.length; k++) if (!done.has(k)) open.push(k);
  if (!open.length) { S.done[key] = []; open = list.map((_, k) => k); }
  const idx = open[(Math.random() * open.length) | 0];
  const p = list[idx];
  S.cur = {L, idx, p, g: [...p].map(c => c === '.' ? 0 : +c), n: new Array(81).fill(0), elims: [], t: 0, hints: 0, checks: 0, marked: [], won: false, undo: []};
  save(); openGame();
}
function openGame() {
  const c = G();
  SOL = SD.solution(SD.parse(c.p));
  GRADE = SD.solveLogic(SD.parse(c.p));
  U.view = 'game'; U.sel = -1; U.focus = 0; U.armed = false; U.hint = null; U.sheet = null; U.pencil = false;
  render();
}
function snapshot() { const c = G(); c.undo.push({g: c.g.slice(), n: c.n.slice()}); if (c.undo.length > 200) c.undo.shift(); }
function undo() { const c = G(); const u = c.undo.pop(); if (!u) return; c.g = u.g; c.n = u.n; c.marked = []; U.hint = null; save(); render(); }
const bit = SD.bit;
// candidates from placements (what the filter and auto-notes use)
function liveCands() { return SD.cands(Int8Array.from(G().g)); }
function clashes() {
  const g = G().g, bad = new Set();
  for (const h of SD.HOUSES) { const seen = {}; for (const i of h) if (g[i]) { if (seen[g[i]] != null) { bad.add(i); bad.add(seen[g[i]]); } else seen[g[i]] = i; } }
  return bad;
}
function wrongCells() { const c = G(), out = []; for (let i = 0; i < 81; i++) if (c.g[i] && !given(i) && c.g[i] !== SOL[i]) out.push(i); return out; }
function counts() { const k = new Array(10).fill(0); for (const v of G().g) if (v) k[v]++; return k; }

function setDigit(i, d) {
  const c = G();
  if (given(i) || c.won) return;
  snapshot();
  if (c.g[i] === d) { c.g[i] = 0; }
  else {
    c.g[i] = d; c.n[i] = 0;
    if (S.settings.autoClean) for (const j of SD.PEERS[i]) c.n[j] &= ~bit(d);
    if (d === SOL[i]) U.okCell = i;
  }
  c.marked = c.marked.filter(x => x !== i);
  U.hint = null;
  U.focus = c.g[i] || U.focus;
  checkWin(); save(); render();
}
function toggleNote(i, d) {
  const c = G();
  if (given(i) || c.g[i] || c.won) return;
  snapshot();
  c.n[i] ^= bit(d);
  U.hint = null; save(); render();
}
function erase() {
  const c = G(), i = U.sel;
  if (i < 0 || given(i) || c.won) return;
  if (!c.g[i] && !c.n[i]) return;
  snapshot();
  c.g[i] = 0; c.n[i] = 0; c.marked = c.marked.filter(x => x !== i);
  U.hint = null; save(); render();
}
function fillNotes() {
  const c = G(); if (c.won) return;
  snapshot();
  const cand = liveCands();
  for (const [i, d] of c.elims) cand[i] &= ~bit(d);
  for (let i = 0; i < 81; i++) if (!c.g[i]) c.n[i] = cand[i];
  U.hint = null; U.fillArm = false; save(); render(); toast('Notes filled in', true);
}
function check() {
  const c = G(); if (c.won) return;
  const w = wrongCells(); c.checks++;
  c.marked = w;
  save(); render();
  toast(w.length ? (w.length === 1 ? '1 number is wrong' : w.length + ' numbers are wrong') : 'No mistakes so far');
}
function checkWin() {
  const c = G();
  for (let i = 0; i < 81; i++) if (c.g[i] !== SOL[i]) return;
  c.won = true; U.sel = -1; U.hint = null; U.focus = 0;
  const st = S.stats[LV[c.L].key];
  st.solved++; st.time += c.t; if (!st.best || c.t < st.best) st.best = c.t; if (!c.hints) st.clean++;
  if (!S.done[LV[c.L].key].includes(c.idx)) S.done[LV[c.L].key].push(c.idx);
  setTimeout(() => { U.sheet = 'win'; render(); }, 650);
}

// ---------- input ----------
function tapCell(i) {
  const c = G();
  if (S.settings.input === 'digit' && U.focus && !c.won) {
    if (given(i) || (c.g[i] && c.g[i] !== U.focus)) { U.focus = c.g[i]; U.sel = i; render(); return; }
    U.sel = i;
    if (U.pencil && !c.g[i]) toggleNote(i, U.focus); else setDigit(i, U.focus);
    return;
  }
  // Cell first, but a number was picked from the pad (nothing selected): tapping a cell places that number.
  // Tapping a given or a different number selects it as usual instead.
  if (U.armed && U.focus && U.sel < 0 && !c.won && !given(i) && (!c.g[i] || c.g[i] === U.focus)) {
    if (U.pencil) { if (!c.g[i]) toggleNote(i, U.focus); } else setDigit(i, U.focus);
    return;
  }
  U.sel = i; U.armed = false;
  if (c.g[i]) U.focus = c.g[i];
  render();
}
function tapKey(d, long) {
  const c = G(); if (c.won) return;
  if (S.settings.input === 'digit') { U.focus = U.focus === d ? 0 : d; render(); return; }
  const i = U.sel;
  if (i >= 0 && !given(i) && !(c.g[i] && c.g[i] !== d && (U.pencil || long))) {
    if (U.pencil !== !!long) { if (!c.g[i]) { U.focus = d; toggleNote(i, d); } return; }
    // A placed number lets go of the cell, so the next number key only changes which number you're looking at.
    U.sel = -1; U.armed = false; setDigit(i, d); return;
  }
  // nothing editable selected: the number key works as a filter
  U.focus = U.focus === d ? 0 : d; U.sel = -1; U.armed = !!U.focus; render();
}

// ---------- hints ----------
// Before any technique: point out wrong numbers, then notes that have lost the right answer.
// Otherwise SD.coach picks the easiest move to spot and the clues go one at a time: number, area, what blocks it, answer.
function startHint() {
  const c = G(); if (c.won) return;
  const h0 = U.hint;
  if (h0) {
    if (h0.kind === 'tech') { if (h0.frame < h0.frames.length - 1) { h0.frame++; render(); } else hintDo(); return; }
    if (h0.level < h0.max) { h0.level++; render(); } else if (h0.kind !== 'none') hintDo(); else { U.hint = null; render(); }
    return;
  }
  c.hints++; save();
  U.sel = -1; U.focus = 0; U.armed = false;   // a number picked before the hint shouldn't get placed by a stray tap
  const w = wrongCells();
  if (w.length) { U.hint = {kind: 'wrong', cells: w, level: 1, max: 2}; render(); return; }
  const lostNote = []; for (let i = 0; i < 81; i++) if (!c.g[i] && c.n[i] && !(c.n[i] & bit(SOL[i]))) lostNote.push(i);
  if (lostNote.length) { U.hint = {kind: 'note', cells: lostNote, level: 1, max: 2}; render(); return; }
  const g = Int8Array.from(c.g), h = SD.coach(g, c.elims);
  if (!h) { U.hint = {kind: 'none', level: 1, max: 1}; render(); return; }
  U.hint = {kind: 'tech', steps: h.steps, more: h.more, frame: 0, frames: SD.tell(h.steps, g, c.elims)};
  render();
}
function hintDo() {
  const c = G(), h = U.hint; if (!h) return;
  snapshot();
  if (h.kind === 'wrong') { for (const i of h.cells) c.g[i] = 0; c.marked = []; }
  else if (h.kind === 'note') { for (const i of h.cells) c.n[i] |= bit(SOL[i]); }
  else if (h.kind === 'tech') {
    for (const s of h.steps) {
      if (s.elim) for (const e of SD.memo(s)) { c.elims.push(e); c.n[e[0]] &= ~bit(e[1]); }
      if (s.place) {
        const [i, d] = s.place; c.g[i] = d; c.n[i] = 0;
        if (S.settings.autoClean) for (const j of SD.PEERS[i]) c.n[j] &= ~bit(d);
        U.sel = -1; U.armed = false; U.focus = d; U.okCell = i;
      }
    }
  }
  U.hint = null; checkWin(); save(); render();
}
// board props for the open hint
function hintBoard() {
  const h = U.hint, c = G();
  if (!h) return null;
  if (h.kind === 'wrong' || h.kind === 'note') {
    const m = {}; if (h.level >= 2) for (const i of h.cells) m[i] = ' he';
    return {marks: m};
  }
  if (h.kind !== 'tech') return null;
  const f = h.frames[h.frame];
  return frameBoard(f, i => c.n[i], f.before, c.g);
}
function hintCard() {
  const h = U.hint;
  const dots = (n, at) => `<div class="steps">${Array.from({length: n}, (_, k) => `<i class="${k <= at ? 'on' : ''}"></i>`).join('')}</div>`;
  let title = 'Hint', body = '', btns = '', prog = '';
  if (h.kind === 'none') { body = 'I couldn\'t find a step from here. Try checking for mistakes.'; }
  else if (h.kind === 'wrong') {
    title = 'Something\'s off'; prog = dots(2, h.level - 1);
    body = h.level === 1 ? `${h.cells.length === 1 ? 'One of your numbers is' : h.cells.length + ' of your numbers are'} wrong, so the logic from here won't work out.` : 'The wrong numbers are circled in red.';
    btns = h.level === 1 ? `<button class="btn sm ink" data-act="hint">Show me</button>` : `<button class="btn sm ink" data-act="hintdo">Remove ${h.cells.length === 1 ? 'it' : 'them'}</button>`;
  } else if (h.kind === 'note') {
    title = 'Check your notes'; prog = dots(2, h.level - 1);
    body = h.level === 1 ? `${h.cells.length === 1 ? 'A cell is' : h.cells.length + ' cells are'} missing the right number in its notes, which can lead you the wrong way.` : 'The cells are circled in red.';
    btns = h.level === 1 ? `<button class="btn sm ink" data-act="hint">Show me</button>` : `<button class="btn sm ink" data-act="hintdo">Fix the notes</button>`;
  } else {
    const f = h.frames[h.frame], last = h.frame === h.frames.length - 1, places = h.steps.some(s => s.place);
    title = 'Think it through'; prog = `<span class="count">${h.frame + 1} of ${h.frames.length}</span>`;
    body = f.say + (last && !places ? ` It takes ${h.more === 1 ? 'one more move' : 'a few more moves'} to reach a number from here. Tap Hint again for the next one.` : '');
    if (f.tip) body += `<span class="tip">${f.tip}</span>`;
    btns = (h.frame ? `<button class="btn sm" data-act="hintback">Back</button>` : '')
      + (last ? `<button class="btn sm gold" data-act="hintdo">${places ? 'Place it' : 'Got it'}</button>` : `<button class="btn sm ink" data-act="hint">Next clue</button>`)
      + (last ? (SD.TECH[f.t].tier >= 2 ? `<button class="link" data-act="lesson" data-t="${f.t}">About ${SD.TECH[f.t].name}</button>` : '') : `<button class="link" data-act="hintx">I'll take it from here</button>`);
  }
  return `<div class="hintcard"><div class="top"><span class="label">${title}</span>${prog}<button class="x" data-act="hintx" aria-label="Close">${I.x}</button></div>
    <p>${body}</p>${btns ? `<div class="row" style="align-items:center">${btns}</div>` : ''}</div>`;
}

// ---------- walkthrough frames on a board ----------
// Turns a walkthrough frame into boardHTML props. own(i) = the player's notes (none in lessons); cand = notes before the step.
function frameBoard(f, own, cand, g) {
  const marks = {}, x = {}, ghost = {}, answer = {}, suppose = {}, hide = new Set();
  const add = (i, k) => { marks[i] = (marks[i] || '') + ' ' + k; };
  for (const h of f.rays || []) for (const i of SD.HOUSES[h]) add(i, 'hr');
  for (const h of f.tint || []) for (const i of SD.HOUSES[h]) add(i, 'hh');
  if (f.same) for (let i = 0; i < 81; i++) if (g[i] === f.same) add(i, 'same');
  for (const i of f.from || []) add(i, 'hf');
  for (const i of f.blocked || []) add(i, 'hb');
  for (const i of f.gold || []) add(i, 'hp');
  const mask = f.notesDigit ? bit(f.notesDigit) : 511;
  for (const i of f.notes || []) { ghost[i] = cand[i] & mask; hide.add(i); }
  for (const [i, d] of f.strike || []) x[i] = (x[i] || 0) | bit(d);
  if (f.answer) { add(f.answer[0], 'ht'); answer[f.answer[0]] = f.answer[1]; hide.add(f.answer[0]); }
  for (const [i, d] of f.suppose || []) { add(i, 'hs'); suppose[i] = d; hide.add(i); }
  for (const [i, d] of f.maybe || []) { add(i, 'hm'); suppose[i] = d + '?'; hide.add(i); }
  let hl = 0; for (const d of (f.hl || []).concat(f.notesDigit ? [f.notesDigit] : [])) hl |= bit(d);
  return {marks, x, ghost, answer, suppose, hl, n: i => (f.notesDigit || hide.has(i)) ? 0 : own(i)};
}

// ---------- rendering ----------
function fmt(t) { t = Math.floor(t); const m = Math.floor(t / 60), s = t % 60; return m + ':' + String(s).padStart(2, '0'); }
function render() {
  if (U.view === 'game' && G()) $app.innerHTML = gameView();
  else if (U.view === 'learn') $app.innerHTML = learnView();
  else { U.view = 'home'; $app.innerHTML = homeView(); }
  if (U.sheet) $app.insertAdjacentHTML('beforeend', sheetView());
  if (U.toast) $app.insertAdjacentHTML('beforeend', `<div class="toast">${U.toast}${U.toastUndo ? '<button class="tundo" data-act="toastundo">Undo</button>' : ''}</div>`);
  U.okCell = -1;
}
function themeBtn() { return `<button class="icon" data-act="theme" aria-label="Light or dark">${isDark() ? I.sun : I.moon}</button>`; }

function homeView() {
  const c = G();
  const cont = c && !c.won ? (() => {
    const filled = c.g.filter((v, i) => v && !given(i)).length, empty = [...c.p].filter(x => x === '.').length;
    return `<button class="cont" data-act="continue"><div><b>Continue</b><span>${LV[c.L].name} · ${fmt(c.t)} · ${Math.round(100 * filled / empty)}% filled</span></div><span class="go">${I.back.replace('M15 5l-7 7 7 7', 'M9 5l7 7-7 7')}</span></button>`;
  })() : '';
  const learnedN = SKILLS.filter(t => S.learned[t]).length;
  return `<header class="sky"><div class="left"></div><h1>${NAME}</h1><div class="right">${themeBtn()}<button class="icon" data-act="settings" aria-label="Settings">${I.menu}</button></div></header>
  <div class="page">
    ${cont ? `<div class="sec">${cont}</div>` : ''}
    <div class="sec"><span class="label">New puzzle</span>
      ${LV.map((l, L) => `<button class="lvl" data-act="new" data-l="${L}"><div class="dots">${[0, 1, 2, 3, 4].map(k => `<i class="${k <= L ? 'on' : ''}"></i>`).join('')}</div>
        <div class="tx"><b>${l.name}</b><span>${l.blurb}</span></div><em>${S.stats[l.key].solved ? S.stats[l.key].solved + ' solved' : ''}</em></button>`).join('')}
    </div>
    <div class="sec"><span class="label">Training</span>
      <button class="dojo" data-act="learn"><div class="belt">${learnedN}<small>/${SKILLS.length}</small></div><div><b>The Dojo</b><span>How to solve in your head, plus ${SD.ORDER.length} techniques up to the Swordfish. Watch each one worked through, then try it yourself. ${learnedN ? learnedN + ' practiced.' : ''}</span></div></button>
    </div>
    <p class="ver">build __BUILD__</p>
  </div>`;
}

function boardHTML(o) {
  // o: {g, given(i), n(i), marks, x, ghost, focus, sel, interactive, bad:Set, okCell}
  let h = '';
  const sel = o.sel, focus = o.focus;
  const fc = focus ? o.cand : null;
  for (let i = 0; i < 81; i++) {
    const r = SD.ROW(i), col = SD.COL(i), v = o.g[i];
    let cls = 'c';
    if (col === 2 || col === 5) cls += ' br'; if (r === 2 || r === 5) cls += ' bb'; if (col === 8) cls += ' e9'; if (r === 8) cls += ' r9';
    if (v && !o.given(i)) cls += ' u';
    const hm = o.marks[i];
    if (hm) cls += hm + (i === sel ? ' hsel' : '');
    else if (i === sel) cls += ' sel';
    else if (focus && v === focus) cls += ' same';
    else if (focus && o.spots && !v && fc && (fc[i] & bit(focus)) && (!o.n(i) || (o.n(i) & bit(focus)))) cls += ' can';
    else if (sel >= 0 && !U.hint && SD.sees(sel, i)) cls += ' peer';
    if (o.bad.has(i)) cls += ' bad';
    if (i === o.okCell) cls += ' ok';
    let inner = '';
    if (v) inner = v;
    else {
      const nm = o.n(i) || 0, xm = (o.x && o.x[i]) || 0, gm = (o.ghost && o.ghost[i]) || 0;
      if (nm || xm || gm) {
        inner = '<span class="n">';
        for (let d = 1; d <= 9; d++) {
          const b = bit(d);
          if (xm & b) inner += `<s class="x">${d}</s>`;
          else if ((nm | gm) & b && o.marks[i] && o.hl && (o.hl & b) && / h[pt]/.test(o.marks[i])) inner += `<s class="f">${d}</s>`;
          else if (nm & b) inner += `<s class="${focus === d ? 'f' : ''}">${d}</s>`;
          else if (gm & b) inner += `<s class="g">${d}</s>`;
          else inner += '<s></s>';
        }
        inner += '</span>';
      }
      if (o.answer && o.answer[i]) inner += `<span class="ans">${o.answer[i]}</span>`;
      else if (o.suppose && o.suppose[i]) inner += `<span class="ans sp">${o.suppose[i]}</span>`;
    }
    h += o.interactive ? `<button class="${cls}" data-act="${o.act || 'cell'}" data-i="${i}">${inner}</button>` : `<div class="${cls}">${inner}</div>`;
  }
  return `<div class="board">${h}</div>`;
}

function gameView() {
  const c = G();
  const hb = hintBoard() || {};
  const bad = clashes();
  if (S.settings.mistakes === 'live') for (const i of wrongCells()) bad.add(i);
  for (const i of c.marked) bad.add(i);
  const k = counts();
  const board = boardHTML({g: c.g, given, n: hb.n || (i => c.n[i]), marks: hb.marks || {}, x: hb.x, ghost: hb.ghost, hl: hb.hl, answer: hb.answer, suppose: hb.suppose, focus: c.won || U.hint ? 0 : U.focus, sel: U.sel, interactive: true, spots: S.settings.spots, bad, okCell: U.okCell, cand: liveCands()});
  const filled = c.g.filter(Boolean).length;
  const status = c.won ? `<div class="status"><b>Solved</b> in ${fmt(c.t)}</div>`
    : `<div class="status">${U.focus ? `<span><b>${U.focus}</b>: ${9 - k[U.focus]} left${U.armed && U.sel < 0 && k[U.focus] < 9 ? ` · tap a cell to ${U.pencil ? 'note' : 'place'} it` : ' to place'}</span>` : `<span>${81 - filled} cells to go · ${SD.notesNeeded(GRADE.counts)}</span>`}${S.settings.input === 'digit' ? '<span>· Number first</span>' : ''}</div>`;
  const lv = LV[c.L];
  return `<header class="sky"><div class="left"><button class="icon" data-act="home" aria-label="Home">${I.back}</button></div><h1>${lv.name}</h1>
    <div class="right">${S.settings.timer ? `<span class="clock" id="clock">${fmt(c.t)}</span>` : ''}<button class="icon" data-act="gamemenu" aria-label="Menu">${I.menu}</button></div></header>
  <div class="game ${U.hint ? 'hinting' : ''}">
    <div class="boardwrap">${board}</div>
    <div class="msgs">${U.hint ? hintCard() : status}</div>
    <div class="tools" style="grid-template-columns:repeat(${S.settings.fillBtn ? 6 : 5},1fr)">
      <button class="tool" data-act="undo" ${c.undo.length && !c.won ? '' : 'disabled'}><span class="ic">${I.undo}</span>Undo</button>
      <button class="tool" data-act="erase" ${c.won ? 'disabled' : ''}><span class="ic">${I.erase}</span>Erase</button>
      <button class="tool ${U.pencil ? 'on' : ''}" data-act="pencil" aria-pressed="${U.pencil}"><span class="ic">${I.pencil}</span>Notes ${U.pencil ? 'on' : 'off'}</button>
      ${S.settings.fillBtn ? `<button class="tool ${U.fillArm ? 'on arm' : ''}" data-act="fill" ${c.won ? 'disabled' : ''}><span class="ic">${I.fill}</span>${U.fillArm ? 'Tap again' : 'Fill notes'}</button>` : ''}
      <button class="tool" data-act="check" ${c.won ? 'disabled' : ''}><span class="ic">${I.check}</span>Check</button>
      <button class="tool ${U.hint ? 'on' : ''}" data-act="hint" ${c.won ? 'disabled' : ''}><span class="ic">${I.bulb}</span>Hint</button>
    </div>
    <div class="pad ${U.pencil ? 'notes' : ''}">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<button class="key ${(U.hint && U.hint.frames ? U.hint.frames[U.hint.frame].same || 0 : U.focus) === d ? 'on' : ''} ${k[d] >= 9 ? 'done' : ''}" data-act="key" data-d="${d}"><b>${d}</b><span>${k[d] >= 9 ? '✓' : 9 - k[d]}</span></button>`).join('')}</div>
  </div>`;
}

// ---------- dojo ----------
function learnView() {
  const groups = [[0, 1, 'Singles', 'Gentle and Easy puzzles only need these.'], [2, 2, 'Medium', 'Notes start to matter here.'], [3, 3, 'Hard', 'Patterns across a whole house.'], [4, 4, 'Expert', 'Chains between cells.']];
  return `<header class="sky"><div class="left"><button class="icon" data-act="home" aria-label="Home">${I.back}</button></div><h1>The Dojo</h1><div class="right">${themeBtn()}</div></header>
  <div class="page">
    <p class="note" style="font-size:14px">Every puzzle here is graded by the hardest technique it needs. Learn a level's techniques and that level's puzzles will always give way.</p>
    <div class="sec"><span class="label">Solve in your head · <span style="text-transform:none;letter-spacing:0;font-weight:500">Start here. No notes.</span></span>
      ${HKEYS.map(t => `<button class="tech" data-act="lesson" data-t="${t}"><div class="tx"><b>${SD.HABITS[t].name}</b><span>${SD.HABITS[t].short}</span></div>
        ${SD.HABITS[t].k ? `<span class="tick ${S.learned[t] ? 'on' : ''}">${I.check}</span>` : ''}</button>`).join('')}
    </div>
    ${groups.map(([a, b, name, sub]) => `<div class="sec"><span class="label">${name} · <span style="text-transform:none;letter-spacing:0;font-weight:500">${sub}</span></span>
      ${SD.ORDER.filter(t => SD.TECH[t].tier >= a && SD.TECH[t].tier <= b).map(t => `<button class="tech" data-act="lesson" data-t="${t}"><div class="tx"><b>${SD.TECH[t].name}</b><span>${SD.TECH[t].short}</span></div>
        <span class="tick ${S.learned[t] ? 'on' : ''}">${I.check}</span></button>`).join('')}
    </div>`).join('')}
  </div>`;
}
// A lesson: the idea in words, a walkthrough on a real position (Back/Next), then "Your turn" on another one.
function exampleState(e) {
  const g = SD.parse(e.g), c = new Uint16Array(81);
  for (let i = 0; i < 81; i++) c[i] = parseInt(e.c.substr(i * 2, 2), 32);
  const step = SD.nextStep({g: Int8Array.from(g), c: Uint16Array.from(c)});
  return {g, c, step};
}
// Is tapping cell i a right answer for this practice position? Any correct find of the same kind counts.
function practiceOK(x, i) {
  const s = x.step, t = s.t;
  if (s.place) {
    const d = s.place[1];
    if (i === s.place[0]) return true;
    if (x.g[i] || !(x.c[i] & bit(d))) return false;
    if (t === 'nakedSingle') return SD.POP[x.c[i]] === 1;
    if (t === 'fullHouse') return [SD.ROW(i), 9 + SD.COL(i), 18 + SD.BOX(i)].some(h => SD.HOUSES[h].filter(j => !x.g[j]).length === 1);
    return [SD.ROW(i), 9 + SD.COL(i), 18 + SD.BOX(i)].some(h => SD.HOUSES[h].filter(j => x.c[j] & bit(d)).length === 1);
  }
  return s.elim.some(([j]) => j === i);
}
function practiceAnswer(x, i) {
  const s = x.step;
  if (i === s.place[0]) return s.place[1];
  if (s.t === 'nakedSingle') return SD.DIG[x.c[i]][0];
  if (s.t === 'fullHouse') for (const h of [SD.ROW(i), 9 + SD.COL(i), 18 + SD.BOX(i)]) if (SD.HOUSES[h].filter(j => !x.g[j]).length === 1) { let m = 511; for (const j of SD.HOUSES[h]) if (x.g[j]) m &= ~bit(x.g[j]); return SD.DIG[m][0]; }
  return s.place[1];
}
const techA = t => { const n = SD.TECH[t].name; if (t === 'pointing') return 'pointing'; const nn = /^[X0-9]/.test(n) ? n : n[0].toLowerCase() + n.slice(1); return (/^[XAEIOU]/.test(n) ? 'an ' : 'a ') + nn; };
function practicePrompt(x, k) {
  const s = x.step, d = s.digits;
  if (k) return {count: `Chase the <b>${d[0]}</b>s. Tap a cell where one has to go.`, band: `Two boxes in a strip already have their <b>${d[0]}</b>. Tap where the third one goes.`,
    gap: `Find a nearly full row, column or box, and tap the gap where the <b>${d[0]}</b> goes.`, either: `In one box, the <b>${x.steps[0].digits[0]}</b> is stuck on a line. Use that to find a cell that has to be <b>${d[0]}</b>, and tap it.`}[k];
  switch (s.t) {
    case 'fullHouse': return 'Find a row, column or box with one empty cell left, and tap that cell.';
    case 'hiddenSingle': return `Find a cell where <b>${s.place[1]}</b> is the only option for its row, column or box. Tap it.`;
    case 'nakedSingle': return 'Find a cell that can only be one number. Tap it.';
    default: {
      const nums = [...new Set(s.elim.map(([, k]) => k))].sort();
      return `Find a cell where ${listOr(nums.map(n => '<b>' + n + '</b>'))} can be crossed off using ${techA(s.t)}. Tap it.`;
    }
  }
}
const listOr = a => a.length < 2 ? String(a[0]) : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1];
// Techniques and "in your head" habits share one lesson sheet.
const info = t => SD.TECH[t] || SD.HABITS[t];
const HKEYS = Object.keys(SD.HABITS), SKILLS = HKEYS.filter(k => SD.HABITS[k].k).concat(SD.ORDER);
const examplesOf = t => SD.HABITS[t] ? SD.habitExamples(t, DATA.levels) : DATA.examples[t] || [];
const loadExample = e => e.steps ? e : exampleState(e);
function lessonSheet() {
  const t = U.lesson, T = info(t), H = !!SD.HABITS[t];
  const ex = examplesOf(t);
  const D = U.demo || (U.demo = {k: 0, mode: 'watch', frame: 0, tk: ex.length > 1 ? 1 : 0, miss: 0, done: false});
  const tierName = H ? 'In your head' : ['Gentle', 'Easy', 'Medium', 'Hard', 'Expert'][T.tier];
  let demo = '';
  if (ex.length) {
    const showAll = T.tier >= 2;
    if (D.mode === 'watch') {
      const x = loadExample(ex[D.k % ex.length]);
      const F = x.steps ? SD.tell(x.steps, x.g) : SD.walk(x.step, x.g, x.c), f = F[Math.min(D.frame, F.length - 1)], last = D.frame >= F.length - 1;
      const fb = frameBoard(f, () => 0, f.before, x.g);
      const board = boardHTML(Object.assign({g: x.g, given: () => true, focus: 0, sel: -1, interactive: false, bad: new Set(), cand: null}, fb));
      demo = `<div class="demo"><div class="dh"><h3>Watch it</h3><span class="count">${Math.min(D.frame, F.length - 1) + 1} of ${F.length}</span></div>
        <div class="mini">${board}</div><p class="say">${f.say}${f.tip ? `<span class="tip">${f.tip}</span>` : ''}</p>
        <div class="pair">${D.frame ? `<button class="btn" data-act="lback">Back</button>` : ''}${last
          ? `<button class="btn" data-act="lanother">Another example</button><button class="btn ink" data-act="ltry">Your turn</button>`
          : `<button class="btn ink" data-act="lnext">Next</button>`}</div></div>`;
    } else {
      const x = loadExample(ex[D.tk % ex.length]);
      const own = i => showAll ? x.c[i] : 0;
      let marks = {}, answer = {}, x2 = {}, say;
      if (D.done) {
        const s = x.step;
        marks[D.hit] = ' ht';
        if (s.place) answer[D.hit] = practiceAnswer(x, D.hit);
        else for (const [i, d] of s.elim) if (i === D.hit) x2[i] = (x2[i] || 0) | bit(d);
        say = `<b>That's it.</b> ${s.place ? 'Nicely found.' : 'That note can go.'} Want to see the full reasoning, or try another?`;
      } else {
        if (D.miss >= 1) { const k = x.step, hs = k.houses ? k.houses.slice(0, 1) : k.house != null ? [k.house] : k.place ? [SD.ROW(k.place[0])] : []; for (const h of hs) for (const i of SD.HOUSES[h]) marks[i] = ' hh'; }
        if (D.wrong != null) marks[D.wrong] = (marks[D.wrong] || '') + ' he';
        say = practicePrompt(x, T.k) + (D.miss === 1 ? ' <span class="soft">Not that one. Look in the shaded area.</span>' : D.miss >= 2 ? ' <span class="soft">Still not it. Want me to show you?</span>' : '');
      }
      const board = boardHTML({g: x.g, given: () => true, n: own, marks, x: x2, answer, focus: 0, sel: -1, interactive: !D.done, act: 'pcell', bad: new Set(), cand: null});
      demo = `<div class="demo"><div class="dh"><h3>Your turn</h3></div><div class="mini">${board}</div><p class="say">${say}</p>
        <div class="pair">${D.done ? `<button class="btn" data-act="lwhy">Show me why</button><button class="btn ink" data-act="ltrymore">Try another</button>`
          : D.miss >= 2 ? `<button class="btn ink" data-act="lwhy">Show me</button>` : `<button class="btn" data-act="lwhy">Show me</button>`}</div></div>`;
    }
  }
  return `<div class="head"><h2>${T.name}</h2><button class="x" data-act="close" aria-label="Close">${I.x}</button></div>
    <div class="lesson col" style="gap:14px"><div><span class="badge">${tierName}</span>${S.learned[t] ? ' <span class="badge done">Practiced</span>' : ''}</div>
    <p class="big">${T.short}</p>
    ${demo}
    ${T.list ? `<ol class="routine">${T.list.map(([a, b]) => `<li><b>${a}</b><span>${b}</span></li>`).join('')}</ol>` : `<h3>What to look for</h3><p>${T.look}</p><h3>Why it works</h3><p>${T.why}</p>`}</div>`;
}

const ex_n = () => examplesOf(U.lesson).length || 1;

// ---------- sheets ----------
function sheetView() {
  let body = '';
  const s = U.sheet;
  if (s === 'lesson') body = lessonSheet();
  else if (s === 'win') {
    const c = G();
    const used = Object.entries(GRADE.counts).sort((a, b) => SD.TECH[a[0]].tier - SD.TECH[b[0]].tier);
    body = `<div class="head"><h2>Solved!</h2><button class="x" data-act="close" aria-label="Close">${I.x}</button></div>
      <p class="lead">${LV[c.L].name} puzzle${c.hints ? '' : ', no hints'}.</p>
      <div class="stats"><div class="stat"><b>${fmt(c.t)}</b><span>Time</span></div><div class="stat"><b>${c.hints}</b><span>Hints</span></div><div class="stat"><b>${S.stats[LV[c.L].key].solved}</b><span>${LV[c.L].name} solved</span></div></div>
      <div class="field"><span class="label">What this puzzle needed</span><div class="chips">${used.map(([t, n]) => `<button class="chip t${SD.TECH[t].tier}" data-act="lesson" data-t="${t}">${SD.TECH[t].name} <em>×${n}</em></button>`).join('')}</div>
      <p class="note">Tap one to study it.</p></div>
      <div class="col"><button class="btn ink" data-act="new" data-l="${c.L}">Next ${LV[c.L].name} puzzle</button>
      <div class="pair">${c.L < 4 ? `<button class="btn" data-act="new" data-l="${c.L + 1}">Try ${LV[c.L + 1].name}</button>` : ''}<button class="btn" data-act="home">Home</button></div></div>`;
  } else if (s === 'gamemenu' || s === 'settings') {
    const st = S.settings;
    const seg = (key, opts) => `<div class="seg">${opts.map(([v, l]) => `<button data-act="set" data-k="${key}" data-v="${v}" aria-pressed="${String(key === 'theme' ? st.theme || 'auto' : st[key]) === String(v)}">${l}</button>`).join('')}</div>`;
    const c = G();
    body = `<div class="head"><h2>${s === 'gamemenu' ? 'Puzzle' : 'Settings'}</h2><button class="x" data-act="close" aria-label="Close">${I.x}</button></div>
      ${s === 'gamemenu' && c && !c.won ? `<div class="col"><div class="pair"><button class="btn" data-act="fillmenu">Fill all notes</button><button class="btn" data-act="clearnotes">Clear all notes</button></div>${U.confirm ? `<div class="confirm"><p>Start this puzzle over? Your numbers and notes will be cleared.</p><div class="pair"><button class="btn sm" data-act="noconfirm">Keep going</button><button class="btn sm ink" data-act="restart">Start over</button></div></div>` : `<button class="btn" data-act="askrestart">Start over</button>`}</div>` : ''}
      <div class="field"><span class="label">Appearance</span>${seg('theme', [['auto', 'Match phone'], ['light', 'Light'], ['dark', 'Dark']])}</div>
      <div class="field"><span class="label">Entering numbers</span>${seg('input', [['cell', 'Cell first'], ['digit', 'Number first']])}
        <p class="note">${st.input === 'cell' ? 'Tap a cell, then a number. Or tap a number first: it lights up where that number already is, and tapping empty cells places it (tap the number again to put it down). Long-press a number to add it as a note.' : 'Tap a number to pick it up (it lights up where that number already is), then tap cells to place it.'}</p></div>
      <div class="field"><span class="label">Mistakes</span>${seg('mistakes', [['check', 'Only when I check'], ['live', 'Show right away']])}
        <p class="note">Numbers that clash with one in the same row, column or box always show in red.</p></div>
      <div class="field"><span class="label">Notes</span>${seg('autoClean', [['true', 'Auto-remove'], ['false', 'Leave them']])}
        <p class="note">Auto-remove clears a number from the notes in its row, column and box when you place it.</p></div>
      <div class="field"><span class="label">Possible spots</span>${seg('spots', [['false', 'Off'], ['true', 'On']])}
        <p class="note">${st.spots ? 'Picking a number also shades every empty cell where it could still go.' : 'Picking a number only highlights where it already is. Finding where it can go is up to you.'}</p></div>
      <div class="field"><span class="label">Fill notes button</span>${seg('fillBtn', [['true', 'Show'], ['false', 'Hide']])}
        <p class="note">It takes two taps, and Undo puts your notes back. Hidden, it's still here in the puzzle menu.</p></div>
      <div class="field"><span class="label">Timer</span>${seg('timer', [['true', 'Show'], ['false', 'Hide']])}</div>
      ${s === 'settings' ? `<div class="field"><span class="label">Solved</span><div class="stats" style="grid-template-columns:repeat(5,1fr)">${LV.map(l => `<div class="stat"><b>${S.stats[l.key].solved}</b><span>${l.name}</span></div>`).join('')}</div></div>` : ''}`;
  }
  return `<div class="veil" data-act="veil"><div class="sheet" data-stop="1">${body}</div></div>`;
}

// ---------- events ----------
let toastT = 0, fillT = 0;
function toast(t, canUndo) { U.toast = t; U.toastUndo = !!canUndo; render(); clearTimeout(toastT); toastT = setTimeout(() => { U.toast = null; U.toastUndo = false; render(); }, canUndo ? 5000 : 1600); }
let pressT = 0, longFired = false;
$app.addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-act="key"]'); if (!b) return;
  longFired = false; clearTimeout(pressT);
  pressT = setTimeout(() => { longFired = true; if (navigator.vibrate) navigator.vibrate(12); tapKey(+b.dataset.d, true); }, 450);
});
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => $app.addEventListener(ev, () => clearTimeout(pressT)));
$app.addEventListener('contextmenu', e => { if (e.target.closest('[data-act="key"]')) e.preventDefault(); });
$app.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const a = el.dataset.act;
  if (a !== 'fill' && U.fillArm) { U.fillArm = false; clearTimeout(fillT); }
  if (a === 'veil' && e.target.closest('[data-stop]')) return;
  switch (a) {
    case 'theme': toggleTheme(); break;
    case 'home': U.view = 'home'; U.sheet = null; U.hint = null; render(); break;
    case 'continue': openGame(); break;
    case 'new': startPuzzle(+el.dataset.l); break;
    case 'learn': U.view = 'learn'; render(); break;
    case 'lesson': U.lesson = el.dataset.t; U.demo = null; U.sheet = 'lesson'; render(); break;
    case 'lnext': U.demo.frame++; render(); break;
    case 'lback': U.demo.frame = Math.max(0, U.demo.frame - 1); render(); break;
    case 'lanother': U.demo.k++; U.demo.frame = 0; render(); break;
    case 'ltry': Object.assign(U.demo, {mode: 'try', miss: 0, wrong: null, done: false}); if (U.demo.tk % ex_n() === U.demo.k % ex_n() && ex_n() > 1) U.demo.tk++; render(); break;
    case 'ltrymore': U.demo.tk++; if (U.demo.tk % ex_n() === U.demo.k % ex_n() && ex_n() > 1) U.demo.tk++; Object.assign(U.demo, {miss: 0, wrong: null, done: false}); render(); break;
    case 'lwhy': Object.assign(U.demo, {mode: 'watch', k: U.demo.tk, frame: 0}); render(); break;
    case 'pcell': {
      const D = U.demo, x = loadExample(examplesOf(U.lesson)[D.tk % ex_n()]), i = +el.dataset.i;
      if (x.g[i]) break;
      if (practiceOK(x, i)) { D.done = true; D.hit = i; D.wrong = null; S.learned[U.lesson] = true; save(); }
      else { D.miss++; D.wrong = i; }
      render(); break;
    }
    case 'veil': case 'close': U.sheet = U.sheet === 'lesson' && U.view === 'game' && G() && G().won ? 'win' : null; U.confirm = false; render(); break;
    case 'settings': U.sheet = 'settings'; render(); break;
    case 'gamemenu': U.sheet = 'gamemenu'; U.confirm = false; render(); break;
    case 'set': { if (el.dataset.k === 'theme') { if (el.dataset.v === 'auto') delete S.settings.theme; else S.settings.theme = el.dataset.v; save(); applyTheme(); render(); break; }
      let v = el.dataset.v; if (v === 'true') v = true; else if (v === 'false') v = false; S.settings[el.dataset.k] = v; if (el.dataset.k === 'input') { U.sel = -1; U.focus = 0; } save(); render(); break; }
    case 'askrestart': U.confirm = true; render(); break;
    case 'noconfirm': U.confirm = false; render(); break;
    case 'restart': { const c = G(); Object.assign(c, {g: [...c.p].map(x => x === '.' ? 0 : +x), n: new Array(81).fill(0), elims: [], marked: [], undo: [], t: 0, hints: 0}); U.sheet = null; U.confirm = false; U.hint = null; U.sel = -1; save(); render(); break; }
    case 'clearnotes': { const c = G(); snapshot(); c.n = new Array(81).fill(0); U.sheet = null; save(); render(); break; }
    case 'cell': tapCell(+el.dataset.i); break;
    case 'key': if (longFired) { longFired = false; return; } tapKey(+el.dataset.d, false); break;
    case 'undo': undo(); break;
    case 'erase': erase(); break;
    case 'pencil': U.pencil = !U.pencil; render(); break;
    case 'fill': if (U.fillArm) fillNotes(); else { U.fillArm = true; render(); clearTimeout(fillT); fillT = setTimeout(() => { U.fillArm = false; render(); }, 3000); } break;
    case 'fillmenu': U.sheet = null; fillNotes(); break;
    case 'toastundo': clearTimeout(toastT); U.toast = null; U.toastUndo = false; undo(); break;
    case 'check': check(); break;
    case 'hint': startHint(); break;
    case 'hintx': U.hint = null; render(); break;
    case 'hintdo': hintDo(); break;
    case 'hintback': if (U.hint && U.hint.frame) { U.hint.frame--; render(); } break;
  }
});
document.addEventListener('keydown', e => {
  if (U.view !== 'game' || !G() || U.sheet) return;
  if (e.key >= '1' && e.key <= '9') { tapKey(+e.key, e.shiftKey); e.preventDefault(); }
  else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') erase();
  else if (e.key === 'n') { U.pencil = !U.pencil; render(); }
  else if (e.key === 'h') startHint();
  else if (e.key === 'z' && (e.metaKey || e.ctrlKey)) undo();
  else if (e.key.startsWith('Arrow') && U.sel >= 0) {
    const r = SD.ROW(U.sel), c = SD.COL(U.sel);
    const [dr, dc] = {ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1]}[e.key];
    U.sel = ((r + dr + 9) % 9) * 9 + (c + dc + 9) % 9; render(); e.preventDefault();
  }
});

// ---------- timer ----------
setInterval(() => {
  const c = G();
  if (U.view !== 'game' || !c || c.won || document.hidden || U.sheet) return;
  c.t++;
  const el = document.getElementById('clock'); if (el) el.textContent = fmt(c.t);
  if (c.t % 5 === 0) save();
}, 1000);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

// ---------- boot ----------
if (S.cur && !S.cur.won && S.cur.p !== (DATA.levels[S.cur.L] || [])[S.cur.idx]) S.cur = null;   // bank changed under a saved game
render();
