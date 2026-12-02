/* Voyage — estimated MBA CET percentile from marks.
   Built from published past-year score vs percentile tables (2022-2025 and the five 2026 first-attempt slots, all out of 200).
   Each row is [marks out of 200, lowest percentile seen, highest percentile seen]: the spread comes from easier and harder slots.
   The new 150-question paper has no results yet, so it is a scaled, provisional estimate with a wider range. */

const PCT_OLD200 = [
  [60, 55, 70], [70, 65, 78], [80, 75, 84], [85, 80, 88], [90, 88, 92], [95, 90, 95], [100, 92, 95.5], [110, 95, 97.5],
  [115, 97, 98.5], [120, 97.5, 99.3], [125, 98, 99.5], [130, 99, 99.7], [140, 99.5, 99.8], [150, 99.8, 99.95], [160, 99.93, 99.99], [165, 99.97, 99.99], [175, 99.99, 99.99]
];
const PCT_NOTE = {
  old200: 'Estimate from past-year CET tables (marks out of 200). Real percentiles depend on how hard your slot was.',
  new150: 'Provisional. The 150-question paper has no past results yet, so this is the 200-question table scaled down, with a wider range.',
  custom: ''
};
function pctLook(marks200, col) {
  const T = PCT_OLD200;
  if (marks200 <= T[0][0]) return Math.max(1, T[0][col] * marks200 / T[0][0]);
  for (let i = 1; i < T.length; i++) {
    if (marks200 <= T[i][0]) { const a = T[i - 1], b = T[i], f = (marks200 - a[0]) / (b[0] - a[0]); return a[col] + (b[col] - a[col]) * f; }
  }
  return T[T.length - 1][col];
}
/* marks: score obtained, total: marks available, pattern: 'old200' | 'new150' | other. Returns null when no estimate is possible. */
function estPercentile(pattern, marks, total) {
  if (pattern !== 'old200' && pattern !== 'new150') return null;
  if (!(total > 0) || marks == null) return null;
  if (total < (pattern === 'old200' ? 200 : 150) * 0.9) return null;   // a short or partial mock says nothing about a real percentile
  const eq = marks / total * 200;                       // marks on a 200 scale
  let lo = pctLook(eq, 1), hi = pctLook(eq, 2);
  if (pattern === 'new150') { const w = (100 - (lo + hi) / 2) * 0.25; lo = Math.max(0, lo - w); hi = Math.min(99.99, hi + w); }
  return { lo, hi, mid: (lo + hi) / 2, provisional: pattern === 'new150', note: PCT_NOTE[pattern] };
}
const fmtPct = p => (p >= 99.9 ? p.toFixed(2) : p >= 99 ? p.toFixed(1) : String(Math.round(p * 10) / 10));
if (typeof module !== 'undefined') module.exports = { PCT_OLD200, estPercentile, fmtPct };
