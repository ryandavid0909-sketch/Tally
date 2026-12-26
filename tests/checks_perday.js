// 50 auto-break controls from a generated set. The original answer key only has a global breakLine "yes". v3 no longer accepts that as proof of three separate deductions,
// so those controls now stay unresolved by design. This file reruns the same 50 controls with the per-day facts
// the generator's world implies (each auto-deducted day: deduction 30, break worked through).
// Run from the repository root: jsc tests/checks_perday.js -- engine.js
load(arguments[0] || 'engine.js');
function tmin(t) { var p = t.split(':'); return +p[0] * 60 + +p[1]; }
var cs = JSON.parse(read('tests/heldout_fresh_8080.json')).filter(function (c) { return c.truth.family === 'autobreak'; });
var ok = 0, partial = 0, other = [];
cs.forEach(function (c) {
  var o = {}; for (var x in c.oracle) o[x] = c.oracle[x];
  var sh = c.worker.shifts.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : tmin(a.in) - tmin(b.in); });
  o.deductions = sh.map(function (s, i) { var span = (tmin(s.out) - tmin(s.in) + 1440) % 1440; if (span >= 300 && !s.breakMin) { o['took:' + i] = 'worked'; return 30; } return +(s.breakMin || 0); }).join(',');
  var ev = {}, r;
  for (var i = 0; i <= 8; i++) { r = ShiftProof.investigate(c.worker, ev); if (!r.next) break; var k = r.next.key; ev[k] = o[k] == null ? 'unavailable' : o[k]; (r.next.alsoKeys || []).forEach(function (a) { if (o[a] != null && ev[a] == null) ev[a] = o[a]; }); }
  var v = r.conclusion;
  if (v.type === 'supported' && v.owedCents === c.truth.owed_cents) ok++; else { if (v.type === 'partial') partial++; other.push(c.id + ':' + v.type + ':' + v.owedCents); }
});
print('Per-day controls with correct positive amount: ' + ok + '/50' + (other.length ? ' | others: ' + other.join(', ') : ''));
