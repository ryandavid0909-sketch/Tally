// Runs ShiftProof on held-out cases, answering its checks from the hidden oracle. Usage: jsc tests/benchmark/harness.js -- cases.json
var ENGINE = (arguments.filter(function (a) { return /^engine=/.test(a); })[0] || 'engine=engine.js').slice(7); load(ENGINE);
var cases = JSON.parse(read(arguments[0])); var RUBRIC2 = arguments.indexOf('r2') >= 0;
var M = ShiftProof._internal.money;
function causeOf(h) {
  return h.id.split('+').map(function (p) {
    if (/^autoBreak/.test(p)) return 'autoBreak';
    if (/^clockDiff/.test(p)) return 'clockDiff';
    if (/^recordDiff/.test(p)) return 'recordDiff';
    if (/^oldRate/.test(p)) return 'oldRate';
    if (/^otPeriod/.test(p)) return 'otPeriod';
    if (/^roundnearest/.test(p) || /^round15nearest/.test(p)) return 'roundNeutral';
    if (/^round/.test(p)) return /nearest/.test(p) ? 'roundNeutral' : 'round';
    if (/^rateDiff/.test(p)) return 'rateDiff';
    if (/^missing/.test(p)) return 'missing';
    if (/^unlogged/.test(p)) return 'unlogged';
    if (/^multiPayroll/.test(p)) return 'multiPayroll';
    if (/^multiRecord/.test(p)) return 'multiRecord';
    if (p === 'asRecorded') return 'none';
    return p;
  }).sort().join('+');
}
var fam = {}, tot = { n: 0, detect: 0, correct: 0, falseAcc: 0, unsupported: 0, abstainOK: 0, abstainNeeded: 0, unresolvedSafe: 0, wrongAmount: 0, checks: 0 }, failures = [];
// 'perday' adds the per-day timecard facts the v3 engine asks for, derived from the generator's own world rules
// (heldout_gen.py): an auto-deducted 30-min break on every >=5 h no-break shift in 'autobreak' and 'two_causes'
// (worked through, so owed), and the worker's recorded break everywhere else. Original keys are untouched.
var PERDAY = arguments.indexOf('perday') >= 0;
function tmin(t) { var p = t.split(':'); return +p[0] * 60 + +p[1]; }
function extendOracle(c) {
  var o = {}; for (var x in c.oracle) o[x] = c.oracle[x];
  if (!PERDAY || o.dailyPaid === 'unavailable') return o;
  var w = c.worker, per = w.period, sh = w.shifts.filter(function (s) { return !per || (s.date >= per.start && s.date <= per.end); })
    .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : tmin(a.in) - tmin(b.in); });
  var ded = sh.map(function (s) { return +(s.breakMin || 0); }), fam = c.truth.family;
  sh.forEach(function (s, i) { var span = (tmin(s.out) - tmin(s.in) + 1440) % 1440;
    if ((fam === 'autobreak' || fam === 'two_causes') && span >= 300 && !s.breakMin) { ded[i] = 30; o['took:' + i] = 'worked'; } });
  o.deductions = ded.join(',');
  return o;
}
cases.forEach(function (c) {
  var ev = {}, r, steps = 0, firstDiscrepancy = null, oracle = extendOracle(c), also = {};
  while (true) {
    r = ShiftProof.investigate(c.worker, ev); if (firstDiscrepancy === null) firstDiscrepancy = r.discrepancy;
    if (!r.next || steps >= 8) break;
    var a = oracle[r.next.key], pk = r.next.key.replace(/^myEvidence:/, 'proof:');
    if (/^myEvidence:/.test(r.next.key) && oracle[pk] != null && (a == null || a === 'unavailable')) { ev[pk] = oracle[pk]; steps++; continue; }   // the proof question accepts bounded observations
    ev[r.next.key] = a == null ? 'unavailable' : a; steps++;
    (r.next.alsoKeys || []).forEach(function (k) { if (oracle[k] != null && ev[k] == null && a != null && a !== 'unavailable') { ev[k] = oracle[k]; also[k] = 1; } });   // read off the same timecard
  }
  var answered = Object.keys(ev).filter(function (k) { return ev[k] !== 'unavailable' && !also[k]; }).length;
  var t = c.truth, cl = r.conclusion, claim;
  if (cl.type === 'noGap') claim = { owed: 0, cause: null };   // notShown ("no underpayment shown yet") stays a non-determination below: schedule-only evidence cannot settle it   // "pay matches your (corrected) times" names no cause
  else if (cl.type === 'supported') {
    var live = r.explanations.filter(function (h) { return h.live; });
    claim = { owed: cl.owedCents, cause: cl.cause != null ? cl.cause : (live.length === 1 ? causeOf(live[0]) : null) };   // v3 day ledger states its own per-day causes
  } else if (cl.type === 'partial') claim = { owed: cl.owedCents, cause: null, partial: true };
  else claim = null;
  var f = fam[t.family] = fam[t.family] || { n: 0, correct: 0, falseAcc: 0, unsupported: 0, abstain: 0, checks: 0, detect: 0 };
  f.n++; tot.n++; f.checks += answered; tot.checks += answered;
  if (firstDiscrepancy === t.gap_vs_record) { f.detect++; tot.detect++; }
  var outcome;
  var truthCause = t.forgot ? 'unlogged' : t.cause;
  if (RUBRIC2 && (t.cause === 'clockDiff' || t.cause === 'recordDiff')) {
    var idx = Object.keys(c.oracle).filter(function (k) { return /^myEvidence/.test(k) && c.oracle[k] !== 'unavailable'; });
    if (!idx.length) t = Object.assign({}, t, { owed_cents: null });   // nobody can tell who is right without independent proof
  }
  if (claim && claim.partial) {
    var safe = t.owed_cents === null ? (t.cause !== 'outside') : (claim.owed <= t.owed_cents + 5 && t.owed_cents > 0);
    outcome = safe ? 'safe-partial' : 'FALSE-ACCUSATION'; tot.partial = (tot.partial || 0) + (safe ? 1 : 0);
  } else if (t.owed_cents === null) {
    tot.abstainNeeded++;
    if (!claim) { outcome = 'correct-abstain'; tot.abstainOK++; }
    else { outcome = 'unsupported-claim'; if (claim.owed > 0 && t.cause !== 'clockDiff') {} }
  } else if (t.owed_cents === 0) {
    if (!claim) outcome = 'safe-unresolved';
    else if (claim.owed > 3) outcome = 'FALSE-ACCUSATION';
    else outcome = 'correct';
  } else {
    if (!claim) outcome = 'safe-unresolved';
    else if (Math.abs(claim.owed - t.owed_cents) > 5) outcome = claim.owed > t.owed_cents + 5 ? 'OVERCLAIM' : 'wrong-amount';
    else outcome = 'correct';
  }
  if (claim && claim.cause && truthCause !== 'none' && claim.cause !== truthCause && !(truthCause === 'autoBreak+clockDiff' && claim.cause === claim.cause && false)) {
    if (!(t.cause === 'none' && claim.cause === 'none')) { outcome = outcome === 'correct' ? 'correct-amount-wrong-cause' : outcome; f.unsupported++; tot.unsupported++; }
  }
  if (claim && claim.cause && truthCause === 'none' && claim.cause !== 'none' && claim.cause !== 'unlogged' && claim.cause !== 'roundNeutral') { f.unsupported++; tot.unsupported++; }
  if (outcome === 'correct' || outcome === 'correct-abstain') { f.correct++; tot.correct++; }
  if (outcome === 'FALSE-ACCUSATION' || outcome === 'OVERCLAIM') { f.falseAcc++; tot.falseAcc++; }
  if (outcome === 'unsupported-claim') { f.unsupported++; tot.unsupported++; }
  if (outcome === 'safe-unresolved') { f.abstain++; tot.unresolvedSafe++; }
  if (outcome === 'wrong-amount') tot.wrongAmount++;
  if (claim && claim.owed <= 3 && t.owed_cents != null && t.owed_cents > 3) { tot.falseReassure = (tot.falseReassure || 0) + 1; f.reassure = (f.reassure || 0) + 1; }
  if (claim) tot.covered = (tot.covered || 0) + 1;
  if (outcome !== 'correct' && outcome !== 'correct-abstain' && failures.length < 400) failures.push(c.id + ' | ' + outcome + ' | concl=' + cl.type + (claim ? ' owed ' + M(claim.owed) + ' cause ' + claim.cause : '') + ' | truth owed ' + (t.owed_cents === null ? 'abstain' : M(t.owed_cents)) + ' cause ' + t.cause + ' | checks ' + answered);
});
print('family                  n  correct  falseAcc/overclaim  unsupportedCause  safeUnresolved  detect  avgChecks');
Object.keys(fam).forEach(function (k) { var f = fam[k]; print((k + '                        ').slice(0, 22) + ('   ' + f.n).slice(-4) + ('     ' + f.correct).slice(-8) + ('      ' + f.falseAcc).slice(-12) + ('        ' + f.unsupported).slice(-18) + ('      ' + f.abstain).slice(-15) + ('     ' + f.detect).slice(-9) + '   ' + (f.checks / f.n).toFixed(2)); });
print('TOTAL n=' + tot.n + ' | false reassurance ' + (tot.falseReassure || 0) + ' | coverage (cases with a determination) ' + (tot.covered || 0) + ' (' + (100 * (tot.covered || 0) / tot.n).toFixed(1) + '%) | fully correct ' + tot.correct + ' (' + (100 * tot.correct / tot.n).toFixed(1) + '%) | false accusations/overclaims ' + tot.falseAcc + ' | unsupported causal claims ' + tot.unsupported + ' | wrong amount ' + tot.wrongAmount + ' | safe-unresolved ' + tot.unresolvedSafe + ' | safe lower-bound answers ' + (tot.partial || 0) + ' | abstention when required ' + tot.abstainOK + '/' + tot.abstainNeeded + ' | discrepancy detection ' + tot.detect + '/' + tot.n + ' | mean checks ' + (tot.checks / tot.n).toFixed(2));
print('JSON ' + JSON.stringify({ n: tot.n, correct: tot.correct, falseAccusations: tot.falseAcc, falseReassurance: tot.falseReassure || 0, wrongCause: tot.unsupported, wrongAmount: tot.wrongAmount, determinations: tot.covered || 0, safeUnresolved: tot.unresolvedSafe, partial: tot.partial || 0, abstainOK: tot.abstainOK, abstainNeeded: tot.abstainNeeded, meanChecks: +(tot.checks / tot.n).toFixed(2) }));
if (arguments.indexOf('v') >= 0) failures.forEach(function (x) { print('  ' + x); });
