import { parsePuzzle, PEERS, UNITS, UNITS_OF, bit, getHint, candidateState, SolveState, nextStep, T,
  compile, VariantState, variantCandidates, variantHint, variantSingleStep, ck, has } from "../core/index.js";

/** Autocomplete is offered only near the end, so it never solves most of a puzzle for you. */
export const AUTOCOMPLETE_MAX_EMPTY = 9;

/** One game in progress (port of Game.swift). Call `onChange` after mutations. */
export class Game {
  constructor(puzzle, saved = null) {
    this.puzzle = puzzle;
    // Variant puzzles carry their clues; classic ones don't.
    this.cm = puzzle.kind === "variant" && puzzle.features ? compile(puzzle.features) : null;
    this.givens = parsePuzzle(puzzle.puzzle);
    this.solution = parsePuzzle(puzzle.solution);
    this.values = saved?.values?.slice() ?? this.givens.slice();
    this.notes = saved?.notes?.slice() ?? new Array(81).fill(0);
    this.elapsed = saved?.elapsed ?? 0;
    this.mistakes = saved?.mistakes ?? 0;
    this.hintsUsed = saved?.hintsUsed ?? 0;
    this.selected = null;
    this.notesMode = false;
    this.lockMode = false;   // number lock: pick a digit, then tap cells
    this.lockedDigit = null;
    this.lockByDigit = false; // lock was armed by tapping a digit with no cell selected (releasing the digit ends it)
    this.paused = false;
    this.undoStack = [];
    this.redoStack = [];
    this.hint = null;
    this.hintLevel = 0;
    this.shake = null;     // cell to shake on next render
    this.pulse = null;     // cells to pulse on next render
    this.autoRemoveNotes = true;
    // Corner marks ("this digit goes somewhere here"), kept apart from the candidate notes.
    this.corner = saved?.corner?.length === 81 ? saved.corner.slice() : new Array(81).fill(0);
    this.noteKind = "grid";      // which kind the Notes tool writes: "grid" (candidates) or "corner"
    // Colors: a tint per cell (0 = none) and per pencil mark (ck -> color), for following chains.
    this.colors = saved?.colors?.length === 81 ? saved.colors.slice() : new Array(81).fill(0);
    this.candColors = { ...(saved?.candColors ?? {}) };
    this.colorMode = false;
    this.colorPick = 1;
    this.colorTarget = "cells";  // "cells" or "notes"
    this.multi = new Set();      // several cells selected at once (drag, or shift-click)
    this.pop = null;             // cell whose digit pops in on the next render
    // Every change to a cell's digit, with the clock time, for the review after solving.
    this.moves = Array.isArray(saved?.moves) ? saved.moves.slice() : [];
    this.lastValues = this.values.slice();
    this.assisted = false;
    this.daily = saved?.daily ?? puzzle.daily ?? null;
  }

  /** Records digit changes since the last call (call after every move). */
  sync() {
    for (let c = 0; c < 81; c++) {
      if (this.values[c] === this.lastValues[c]) continue;
      const m = { t: this.elapsed, c, d: this.values[c] };
      if (this.assisted) m.a = 1;
      this.moves.push(m);
    }
    if (this.moves.length > 3000) this.moves.splice(0, this.moves.length - 3000);
    this.lastValues = this.values.slice();
    this.assisted = false;
  }

  /** The cells an action applies to: the multi-selection, or just the selected cell. */
  targets() { return this.multi.size > 1 ? [...this.multi] : this.selected === null ? [] : [this.selected]; }
  extendSelection(c) {
    if (!this.multi.size && this.selected !== null) this.multi.add(this.selected);
    this.multi.add(c);
    this.selected = c;
  }
  snapshot() { return { values: this.values.slice(), notes: this.notes.slice(), corner: this.corner.slice(), colors: this.colors.slice(), candColors: { ...this.candColors } }; }
  restore(s) { this.values = s.values; this.notes = s.notes; this.corner = s.corner ?? this.corner; this.colors = s.colors ?? this.colors; this.candColors = s.candColors ?? this.candColors; }

  // ---- Colors ----
  paint(cells, color) {
    const list = cells.filter((c) => c !== null);
    if (this.paused || !list.length) return;
    this.checkpoint();
    const allSame = list.every((c) => this.colors[c] === color);
    for (const c of list) this.colors[c] = allSame ? 0 : color;
  }
  paintNote(d) {
    const list = this.targets().filter((c) => !this.values[c] && ((this.notes[c] | this.corner[c]) & bit(d)));
    if (!list.length) return;
    this.checkpoint();
    const allSame = list.every((c) => this.candColors[ck(c, d)] === this.colorPick);
    for (const c of list) { if (allSame) delete this.candColors[ck(c, d)]; else this.candColors[ck(c, d)] = this.colorPick; }
  }
  get hasColors() { return this.colors.some((x) => x) || Object.keys(this.candColors).length > 0; }
  clearColors() { if (this.paused || !this.hasColors) return; this.checkpoint(); this.colors = new Array(81).fill(0); this.candColors = {}; }

  toJSON() {
    return { puzzle: this.puzzle, values: this.values, notes: this.notes, elapsed: this.elapsed, mistakes: this.mistakes, hintsUsed: this.hintsUsed,
      corner: this.corner, colors: this.colors, candColors: this.candColors, moves: this.moves, daily: this.daily };
  }
  static fromJSON(j) {
    if (!j || !j.puzzle || !parsePuzzle(j.puzzle.puzzle) || !parsePuzzle(j.puzzle.solution)) return null;
    if (!Array.isArray(j.values) || j.values.length !== 81 || !Array.isArray(j.notes) || j.notes.length !== 81) return null;
    return new Game(j.puzzle, j);
  }

  /** Candidates implied by the board (and the player's notes, if given). */
  candidateState(withNotes = true) {
    if (this.cm) return variantCandidates(this.cm, this.values, withNotes ? this.notes : null);
    return withNotes ? candidateState(this.values, this.notes) : new SolveState(this.values);
  }

  /**
   * Variant-specific highlights for the selected cell: its mirror on a palindrome
   * line, and the cells a knight's / king's move away in Anti-Knight / Anti-King.
   */
  variantFocus() {
    const out = new Map();
    const c = this.selected, f = this.puzzle.features;
    if (c === null || !f) return out;
    for (const line of f.palindromes ?? []) {
      const i = line.cells.indexOf(c);
      if (i < 0) continue;
      const m = line.cells[line.cells.length - 1 - i];
      if (m !== c) out.set(m, "mirror");
    }
    const r = Math.floor(c / 9), k = c % 9;
    const mark = (offs, cls) => {
      for (const [dr, dc] of offs) {
        const rr = r + dr, cc = k + dc;
        if (rr >= 0 && rr < 9 && cc >= 0 && cc < 9 && !out.has(rr * 9 + cc)) out.set(rr * 9 + cc, cls);
      }
    };
    if (f.rules?.antiKnight) mark([[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]], "knight");
    if (f.rules?.antiKing) mark([[-1, -1], [-1, 1], [1, -1], [1, 1]], "knight");
    return out;
  }

  /**
   * Pencil marks that break a rule *obviously*, i.e. without any deduction: the digit
   * is already placed in a cell this one sees (row, column, box, and in variants the
   * diagonals, windows, king/knight cells), it contradicts the cell's own even/odd
   * shading, or it already sits in the same cage / renban line. Sums, thermometers,
   * dots and the like are left for the player to work out.
   * Returns a Set of ck(cell, digit).
   */
  noteConflicts() {
    const out = new Set();
    const v = this.values;
    for (let c = 0; c < 81; c++) {
      if (v[c] || !this.notes[c]) continue;
      for (let d = 1; d <= 9; d++) {
        if (!has(this.notes[c], d)) continue;
        if (this.isNoteBlocked(c, d)) out.add(ck(c, d));
      }
    }
    return out;
  }

  isNoteBlocked(c, d) {
    const v = this.values;
    for (const p of this.peersOf(c)) if (v[p] === d) return true;
    const cm = this.cm;
    if (!cm) return false;
    if (!(cm.cellMask[c] & bit(d))) return true;
    // "No repeats" groups: a digit already placed in the same cage or renban line.
    for (const g of cm.groupsOf[c]) {
      if ((g.type === "cage" || g.type === "renban") && g.cells.some((x) => x !== c && v[x] === d)) return true;
    }
    return false;
  }

  /** Every cell that can't share a digit with `c` (variant rules included). */
  peersOf(c) { return this.cm ? this.cm.peers[c] : PEERS[c]; }

  /**
   * Cells whose notes lose digit d when d is placed in `c`: its peers, plus (variants)
   * the other cells of any cage or renban line, where digits can't repeat.
   */
  noteMates(c) {
    const mates = new Set(this.peersOf(c));
    if (this.cm) for (const g of this.cm.groupsOf[c]) {
      if (g.type === "cage" || g.type === "renban") for (const x of g.cells) if (x !== c) mates.add(x);
    }
    return mates;
  }

  /**
   * Cells whose digit visibly breaks a rule: the same digit twice in a row, column or box
   * (and, in variants, in any other cells that can't repeat). Both cells of each clash are
   * included. It compares only what is on the board, so it gives nothing away.
   */
  clashes() {
    const out = new Set();
    const v = this.values;
    for (let c = 0; c < 81; c++) {
      if (!v[c]) continue;
      for (const p of this.noteMates(c)) if (v[p] === v[c]) { out.add(c); out.add(p); }
    }
    return out;
  }

  /** Worth asking about before it is replaced: any digit, note or color, or a minute on the clock. */
  get hasProgress() {
    return this.moves.length > 0 || this.values.some((v, c) => v !== this.givens[c]) || this.notes.some(Boolean)
      || this.corner.some(Boolean) || this.hasColors || this.elapsed >= 60;
  }

  get isSolved() { return this.values.every((v, i) => v === this.solution[i]); }
  isGiven(c) { return this.givens[c] !== 0; }
  isWrong(c) { return this.values[c] !== 0 && this.values[c] !== this.solution[c]; }
  placedCount(d) { return this.values.filter((v) => v === d).length; }
  get highlightDigit() {
    if (this.lockMode && this.lockedDigit) return this.lockedDigit;
    return this.selected !== null && this.values[this.selected] ? this.values[this.selected] : null;
  }

  // ---- Number lock ----
  toggleLock() {
    if (this.paused) return;
    this.lockMode = !this.lockMode;
    this.lockByDigit = false;
    this.multi.clear();
    if (this.lockMode && !this.lockedDigit && this.selected !== null && this.values[this.selected]) this.lockedDigit = this.values[this.selected];
    if (this.lockMode) this.selected = null;
    else this.lockedDigit = null;
  }

  /**
   * Keypad press: in lock mode it chooses the digit (press again to release it); otherwise it
   * enters it. With no cell selected, it arms number lock with that digit (digit first, then
   * tap cells); pressing the digit again releases it and ends the lock.
   */
  pressDigit(d) {
    if (this.paused) return;
    if (this.lockMode) {
      // No focused cell in lock mode: the digit's highlight is the focus.
      this.lockedDigit = this.lockedDigit === d ? null : d;
      this.selected = null;
      if (!this.lockedDigit && this.lockByDigit) { this.lockMode = false; this.lockByDigit = false; }
      return;
    }
    if (this.selected === null && this.multi.size === 0 && !this.isSolved) {
      this.colorMode = false;
      this.lockMode = true; this.lockByDigit = true; this.lockedDigit = d;
      return;
    }
    this.input(d);
  }

  /** Once all nine of the locked digit are placed, move on to the next digit that isn't finished. */
  advanceLockIfDone() {
    const d = this.lockedDigit;
    if (!d || this.placedCount(d) < 9) return;
    this.lockedDigit = null;
    for (let k = 1; k <= 8; k++) {
      const next = ((d - 1 + k) % 9) + 1;
      if (this.placedCount(next) < 9) { this.lockedDigit = next; return; }
    }
    if (this.lockByDigit) { this.lockMode = false; this.lockByDigit = false; }
  }

  /** Board tap: in lock mode with a digit chosen, applies it to the tapped cell. */
  tapCell(c) {
    if (this.paused) return;
    if (this.colorMode && this.colorTarget === "cells") { this.multi.clear(); this.selected = c; this.paint([c], this.colorPick); return; }
    if (!this.lockMode) { const only = this.multi.size <= 1; this.multi.clear(); this.selected = this.selected === c && only ? null : c; return; }
    const v = this.values[c];
    // Tapping a filled cell switches the lock to its digit (or locks it, if none is chosen yet).
    if (v && v !== this.lockedDigit) { this.lockedDigit = v; return; }
    if (!this.lockedDigit || this.isGiven(c)) return;
    // Apply to the tapped cell without leaving it selected (keyboard users keep their cursor).
    const cursor = this.selected;
    this.selected = c;
    if (!this.notesMode && v === this.lockedDigit) this.erase();
    else this.input(this.lockedDigit);
    this.selected = cursor;
    this.advanceLockIfDone();
  }

  // ---- Autocomplete ----
  /** Cells (in solving order) if the rest needs only singles and the board has no mistakes; else null. */
  autocompletePlan() {
    if (this.isSolved || this.values.some((v, c) => v && v !== this.solution[c])) return null;
    const empty = this.values.filter((v) => v === 0).length;
    if (empty === 0 || empty > AUTOCOMPLETE_MAX_EMPTY) return null;
    const s = this.cm ? new VariantState(this.cm, this.values) : new SolveState(this.values);
    const order = [];
    while (!s.isSolved) {
      const st = this.cm ? variantSingleStep(s) : nextStep(s, T.nakedSingle.rank);
      if (!st) return null;
      for (const p of st.placements) if (!s.values[p.cell]) order.push(p);
      s.apply(st);
    }
    return order.every((p) => p.digit === this.solution[p.cell]) ? order : null;
  }

  /** Starts autocomplete: one undo step for the whole fill. Call fillNext() until it returns false. */
  beginAutocomplete() {
    if (this.paused) return null;
    const plan = this.autocompletePlan();
    if (!plan) return null;
    this.checkpoint();
    this.lockMode = false; this.lockedDigit = null;
    return plan;
  }

  fillCell(p) {
    this.assisted = true;
    this.place(p.cell, p.digit, true);
    this.selected = p.cell;
  }

  /**
   * Puts digit d in cell c and tidies up: the cell's own marks go, and (when `tidy`) d leaves
   * the candidates and corner marks of every cell that can no longer hold it. Typing, Apply,
   * Reveal and autocomplete all place digits through here, so they tidy the same way.
   */
  place(c, d, tidy) {
    this.values[c] = d;
    this.notes[c] = 0; this.corner[c] = 0;
    if (tidy) for (const q of this.noteMates(c)) { this.notes[q] &= ~bit(d); this.corner[q] &= ~bit(d); }
    this.pulseAround(c);
  }

  checkpoint() {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 500) this.undoStack.shift();
    this.redoStack = [];
    this.clearHint();
  }

  input(d) {
    if (this.paused || this.isSolved) return;
    if (this.colorMode && this.colorTarget === "notes") { this.paintNote(d); return; }
    const several = this.multi.size > 1;
    // Notes mode, or several cells selected: the digit goes in as a pencil mark.
    if (this.notesMode || several) {
      const arr = this.notesMode && this.noteKind === "corner" ? this.corner : this.notes;
      const list = this.targets().filter((c) => !this.isGiven(c) && !this.values[c]);
      if (!list.length) return;
      this.checkpoint();
      const all = list.every((c) => arr[c] & bit(d));
      for (const c of list) { if (all) { arr[c] &= ~bit(d); delete this.candColors[ck(c, d)]; } else arr[c] |= bit(d); }
      return;
    }
    const c = this.selected;
    if (c === null || this.isGiven(c) || this.values[c] === d) return;
    this.checkpoint();
    const right = d === this.solution[c];
    // A wrong digit leaves the other cells' notes alone, so undoing it loses nothing.
    this.place(c, d, right && this.autoRemoveNotes);
    this.pop = c;
    if (!right) { this.mistakes++; this.shake = c; }
  }

  erase() {
    if (this.paused) return;
    const list = this.targets().filter((c) => !this.isGiven(c) && (this.values[c] || this.notes[c] || this.corner[c]));
    if (!list.length) return;
    this.checkpoint();
    for (const c of list) { this.values[c] = 0; this.notes[c] = 0; this.corner[c] = 0; }
  }

  undo() {
    if (this.paused) return;
    const s = this.undoStack.pop(); if (!s) return;
    const now = this.snapshot();
    this.redoStack.push(now);
    this.restore(s); this.clearHint();
    this.showChange(now);
  }
  redo() {
    if (this.paused) return;
    const s = this.redoStack.pop(); if (!s) return;
    const now = this.snapshot();
    this.undoStack.push(now);
    this.restore(s); this.clearHint();
    this.showChange(now);
  }
  /** After undo/redo, select the cell that changed, so you can see what was undone. */
  showChange(before) {
    if (this.lockMode) return;
    for (let c = 0; c < 81; c++) {
      if (this.values[c] !== before.values[c] || this.notes[c] !== before.notes[c] || this.corner[c] !== before.corner[c] || this.colors[c] !== before.colors[c]) {
        this.multi.clear(); this.selected = c; return;
      }
    }
  }

  /** True when every empty cell has pencil marks (so the button offers to clear them). */
  get notesFilled() {
    let any = false;
    for (let c = 0; c < 81; c++) if (!this.values[c]) { if (!this.notes[c]) return false; any = true; }
    return any;
  }

  fillAllNotes() {
    this.checkpoint();
    const s = this.candidateState(false);
    for (let c = 0; c < 81; c++) {
      if (this.values[c]) continue;
      let m = s.cands[c];
      // Same "obvious only" rules as the orange warning (adds cage/renban repeats).
      if (this.cm) for (let d = 1; d <= 9; d++) if ((m & bit(d)) && this.isNoteBlocked(c, d)) m &= ~bit(d);
      this.notes[c] = m;
    }
  }

  clearAllNotes() {
    this.checkpoint();
    this.notes = new Array(81).fill(0);
    this.corner = new Array(81).fill(0);
  }

  /** Fill notes button: fills every cell's notes, or clears them if they're already filled. */
  toggleAllNotes() {
    if (this.paused || this.isSolved) return;
    if (this.notesFilled) this.clearAllNotes(); else this.fillAllNotes();
  }

  /** A row, column or box that just became full gets a sweep (full, not necessarily right: it gives nothing away). */
  pulseAround(c) {
    const cells = new Set();
    for (const u of UNITS_OF[c]) if (UNITS[u].every((x) => this.values[x] !== 0)) UNITS[u].forEach((x) => cells.add(x));
    if (cells.size) { this.pulse = [...cells]; this.pulseFrom = c; }
  }

  /** Each request goes one level deeper: 1 technique, 2 where, 3 the move. */
  requestHint() {
    if (this.paused || this.isSolved) return;
    if (!this.hint) {
      this.hint = this.cm ? variantHint(this.cm, this.values, this.notes, this.solution) : getHint(this.values, this.notes, this.solution);
      this.hintLevel = 1;
      this.hintsUsed++;
    } else if (this.hint.kind === "step" && this.hintLevel < 3) this.hintLevel++;
  }
  clearHint() { this.hint = null; this.hintLevel = 0; }

  applyHint() {
    if (this.paused || this.hint?.kind !== "step") return;
    const st = this.hint.step;
    const state = this.candidateState();
    this.checkpoint();
    this.assisted = true;
    for (const e of st.eliminations) {
      if (this.values[e.cell]) continue;
      if (!this.notes[e.cell]) this.notes[e.cell] = state.cands[e.cell];
      this.notes[e.cell] &= ~bit(e.digit);
    }
    for (const p of st.placements) {
      this.place(p.cell, p.digit, this.autoRemoveNotes);
      this.selected = p.cell;
    }
  }

  fixHintProblem() {
    const h = this.hint; if (!h || this.paused) return;
    if (h.kind === "mistakes") { this.checkpoint(); for (const c of h.cells) this.values[c] = 0; }
    else if (h.kind === "badNotes") {
      const cells = h.cells;
      this.checkpoint();
      const s = this.candidateState(false);
      for (const c of cells) this.notes[c] = s.cands[c];
    }
  }

  revealCell() {
    const c = this.selected;
    if (this.paused || c === null || this.values[c] === this.solution[c]) return;
    this.checkpoint();
    this.assisted = true;
    this.place(c, this.solution[c], this.autoRemoveNotes);
    this.hintsUsed++;
  }
}
