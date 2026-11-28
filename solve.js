// Fast drop-in for makefun-diff 1.0.0 (make.fun's own line diff).
//
// Same answer as makefun-diff 1.0.0 for every input, computed faster:
// lines are interned to small integers (one shared Map per case, so equal
// lines share an id), the common prefix/suffix is trimmed, and the edit
// script is found with Myers's greedy search over Int32Arrays (furthest-x
// per diagonal, deletion winning every tie, no edge-diagonal pruning, every
// snake followed to its end). The full V trace is kept so the winning path
// can be backtracked exactly, then the patch is rendered with the same
// hunks, context and "%" rules as the reference.
//
// No dependencies, no I/O, no allocation-heavy path objects: the hot loop
// works only on typed arrays and small integers.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const CONTEXT = 3;

/** A text's lines as integer ids; byId[id] is the line's text (with its "\n" when it had one). */
function tokenize(text, map, byId) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const count = last + (parts[last] !== '' ? 1 : 0);
  const ids = new Int32Array(count);
  for (let i = 0; i < last; i++) {
    const line = parts[i] + '\n';
    let id = map.get(line);
    if (id === undefined) {
      id = byId.length;
      map.set(line, id);
      byId.push(line);
    }
    ids[i] = id;
  }
  if (parts[last] !== '') {
    const line = parts[last];
    let id = map.get(line);
    if (id === undefined) {
      id = byId.length;
      map.set(line, id);
      byId.push(line);
    }
    ids[last] = id;
  }
  return ids;
}

/**
 * The edit script of the trimmed middle (a0..a1 into b0..b1) as merged runs
 * [{ kind, count }] in order, kind 0 = keep, 1 = delete, 2 = insert.
 * Reproduces the reference's search exactly: d ascending, k from -d to d in
 * steps of 2, furthest x wins, deletion on ties, a move past either text's
 * end is no candidate, no edge diagonal is pruned, every snake runs to its
 * end, and the first (d, k) to reach both ends wins.
 */
function myersRuns(a, b, a0, a1, b0, b1) {
  const N = a1 - a0;
  const M = b1 - b0;
  const trace = [];
  // The V arrays store x + 1, so 0 means "diagonal unreachable" and a fresh
  // Int32Array needs no fill.
  // d = 0: the single path starts before both texts and snakes as far as it can.
  let v = new Int32Array(1);
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[a0 + x] === b[b0 + y]) {
    x++;
    y++;
  }
  v[0] = x + 1;
  trace.push(v);
  if (x >= N && y >= M) return [];

  let dFinal = -1;
  let kFinal = 0;
  outer: for (let d = 1; d <= N + M; d++) {
    v = new Int32Array(2 * d + 1);
    const prev = trace[d - 1];
    const off = d - 1; // prev index of diagonal k is k + off
    for (let k = -d; k <= d; k += 2) {
      const iDel = k - 1 + off;
      const iIns = k + 1 + off;
      const xDel1 = iDel >= 0 && iDel < prev.length ? prev[iDel] : 0;
      const xIns1 = iIns >= 0 && iIns < prev.length ? prev[iIns] : 0;
      const xDel = xDel1 - 1;
      const xIns = xIns1 - 1;
      // A deletion needs an old line left on diagonal k-1; an insertion
      // needs a new line left on diagonal k+1 (y = x - (k+1) < M).
      const canDel = xDel1 > 0 && xDel < N;
      const canIns = xIns1 > 0 && xIns - (k + 1) < M;
      if (!canDel && !canIns) continue;
      // Furthest into the old text wins; a tie goes to the deletion.
      let xx;
      if (canDel && (!canIns || xDel + 1 >= xIns)) xx = xDel + 1;
      else xx = xIns;
      let yy = xx - k;
      while (xx < N && yy < M && a[a0 + xx] === b[b0 + yy]) {
        xx++;
        yy++;
      }
      v[k + d] = xx + 1;
      if (xx >= N && yy >= M) {
        dFinal = d;
        kFinal = k;
        break outer;
      }
    }
    trace.push(v);
  }
  if (dFinal < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack: from (dFinal, kFinal) at x = N, undo one edit per level,
  // re-deriving the same choice the forward search made at that (d, k).
  const rev = []; // [kind, count], newest first
  let d = dFinal;
  let k = kFinal;
  let xx = N;
  while (d > 0) {
    const prev = trace[d - 1];
    const off = d - 1;
    const iDel = k - 1 + off;
    const iIns = k + 1 + off;
    const xDel1 = iDel >= 0 && iDel < prev.length ? prev[iDel] : 0;
    const xIns1 = iIns >= 0 && iIns < prev.length ? prev[iIns] : 0;
    const xDel = xDel1 - 1;
    const xIns = xIns1 - 1;
    const canDel = xDel1 > 0 && xDel < N;
    const canIns = xIns1 > 0 && xIns - (k + 1) < M;
    let xPre;
    let kind;
    if (canDel && (!canIns || xDel + 1 >= xIns)) {
      xPre = xDel + 1;
      kind = DELETE;
      k = k - 1;
    } else {
      xPre = xIns;
      kind = INSERT;
      k = k + 1;
    }
    const snake = xx - xPre;
    if (snake > 0) rev.push([KEEP, snake]);
    rev.push([kind, 1]);
    xx = kind === DELETE ? xDel : xIns;
    d--;
  }
  if (xx > 0) rev.push([KEEP, xx]); // the d = 0 snake

  // Reverse and merge runs of the same kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const kind = rev[i][0];
    const count = rev[i][1];
    const lastRun = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (lastRun !== undefined && lastRun.kind === kind) lastRun.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.charCodeAt(line.length - 1) === 10 ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input: its patch as one JSON string. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const byId = [];
  const map = new Map();
  const a = tokenize(input.old, map, byId);
  const b = tokenize(input.new, map, byId);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const mid = myersRuns(a, b, prefix, n - suffix, prefix, m - suffix);
  for (let i = 0; i < mid.length; i++) runs.push(mid[i]);
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) out.push(written('=', byId[a[at]]));
      for (let j = 0; j < c.dels; j++) out.push(written('-', byId[a[c.o + j]]));
      for (let j = 0; j < c.ins; j++) out.push(written('+', byId[b[c.p + j]]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', byId[a[at]]));
  }
  return out.join('');
}
