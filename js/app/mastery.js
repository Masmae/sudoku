// Technique mastery. A technique is mastered after three clean drills (right at the first
// Check, without "Where?" or "Show answer") on three different positions. It then comes back
// for one review drill after a week, and again a month after that.
// Every drill you finish is counted, so the Learn pages can show how often you get it right.

export const CLEAN_TO_MASTER = 3;
export const REVIEW_AFTER_DAYS = [7, 30];
const DAY = 86400000;
const MAX_SEEDS = 30;

/**
 * A technique's record. Older versions stored only a count of correct drills; that count is
 * kept as "legacy" progress, and three or more of them count as mastered from `now`.
 */
export function record(raw, now = Date.now()) {
  if (typeof raw === "number" || raw === undefined || raw === null) {
    const n = Math.max(0, Math.min(CLEAN_TO_MASTER, Number(raw) || 0));
    return { seeds: [], legacy: n, tries: n, clean: n, shown: 0, masteredAt: n >= CLEAN_TO_MASTER ? now : null, reviews: 0,
      dueAt: n >= CLEAN_TO_MASTER ? now + REVIEW_AFTER_DAYS[0] * DAY : null };
  }
  return { seeds: [], legacy: 0, tries: 0, clean: 0, shown: 0, masteredAt: null, reviews: 0, dueAt: null, ...raw };
}

/** Clean drills that count towards mastery (0-3). */
export const cleanCount = (r) => Math.min(CLEAN_TO_MASTER, r.seeds.length + r.legacy);
export const isMastered = (r) => r.masteredAt !== null;
export const reviewDue = (r, now = Date.now()) => r.dueAt !== null && now >= r.dueAt;
/** Share of finished drills that were clean, or null before the first one. */
export const accuracy = (r) => (r.tries ? r.clean / r.tries : null);

/**
 * Records one finished drill and returns the new record plus what it meant:
 * "mastered" (the third clean position), "reviewed" (a review passed), "counted" (one more clean
 * position), "repeat" (clean, but a position already counted), or "practice" (not clean).
 * `seed` identifies the position behind the disguise, so the same one can't be counted twice.
 */
export function recordDrill(raw, { seed, clean, revealed = false }, now = Date.now()) {
  const r = record(raw, now);
  r.seeds = r.seeds.slice();
  r.tries++;
  if (revealed) r.shown++;
  if (!clean) return { record: r, outcome: "practice" };
  r.clean++;
  const fresh = seed && !r.seeds.includes(seed);
  if (fresh) { r.seeds.push(seed); if (r.seeds.length > MAX_SEEDS) r.seeds.shift(); }
  if (!isMastered(r)) {
    if (!fresh) return { record: r, outcome: "repeat" };
    if (cleanCount(r) >= CLEAN_TO_MASTER) {
      r.masteredAt = now; r.reviews = 0; r.dueAt = now + REVIEW_AFTER_DAYS[0] * DAY;
      return { record: r, outcome: "mastered" };
    }
    return { record: r, outcome: "counted" };
  }
  if (reviewDue(r, now)) {
    r.reviews++;
    r.dueAt = r.reviews < REVIEW_AFTER_DAYS.length ? now + REVIEW_AFTER_DAYS[r.reviews] * DAY : null;
    return { record: r, outcome: "reviewed" };
  }
  return { record: r, outcome: fresh ? "counted" : "repeat" };
}

/**
 * What to learn next, in the order of the Learn page (easiest level first): a technique whose
 * review is due, else the first one not mastered yet. `progress` maps technique id -> stored record.
 */
export function nextToLearn(progress, techniques, now = Date.now()) {
  const ordered = techniques.slice().sort((a, b) => a.difficulty - b.difficulty || a.rank - b.rank);
  const due = ordered.find((t) => reviewDue(record(progress[t.id], now), now));
  if (due) return { id: due.id, why: "review" };
  const todo = ordered.find((t) => !isMastered(record(progress[t.id], now)));
  return todo ? { id: todo.id, why: "learn" } : null;
}

/** A short, stable id for a drill position (its digits and candidates before any disguise). */
export function drillSeed(d) {
  let h = 2166136261;
  for (const ch of d.values + d.candidates) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}
