// Regression tests for the five problem classes in the master brief (written BEFORE the v3 engine fixes).
// Run from the repository root: jsc tests/regress_v3.js -- engine.js
load(arguments[0] || 'engine.js');
var SP = ShiftProof, pass = 0, fail = 0;
function check(name, cond, detail) { if (cond) pass++; else { fail++; print('FAIL ' + name + (detail ? ' | ' + detail : '')); } }
function C(r) { return r.conclusion || {}; }
function claim(r) { var c = C(r); return (c.type === 'supported' || c.type === 'partial') ? c.owedCents : 0; }
function demo(src) {
  return { rate: 16.48, workweekStart: 0, period: { start: '2027-01-10', end: '2027-01-16' }, recordSource: src || 'memory',
    shifts: [{ id: 'mon', date: '2027-01-11', in: '16:00', out: '21:00' }, { id: 'wed', date: '2027-01-13', in: '16:00', out: '21:30' },
             { id: 'fri', date: '2027-01-15', in: '17:00', out: '22:00' }, { id: 'sat', date: '2027-01-16', in: '09:00', out: '15:00', breakMin: 30 }],
    stub: { regHours: 19.5, otHours: 0, gross: 321.36 } };
}
var DP = '4.5,5,4.5,5.5', DED = '30,30,30,30';   // Sat's 30 is the break the worker recorded
function T(msg) { return msg; }

// ---- 1. per-day break verification
var r = SP.investigate(demo(), { dailyPaid: DP, breakLine: 'yes' });
check('1a global yes cannot support $24.72', claim(r) < 2472 - 3, C(r).type + ' ' + C(r).owedCents);
check('1a global yes supports nothing per day', claim(r) <= 3, C(r).type + ' ' + C(r).owedCents);
r = SP.investigate(demo(), { dailyPaid: '4.5,?,?,?', breakLine: 'yes' });
check('1b Monday-only + yes: no claim', claim(r) <= 3, C(r).type + ' ' + C(r).owedCents);
r = SP.investigate(demo(), { dailyPaid: DP, deductions: DED, 'took:mon': 'worked' });
check('1c Monday worked through: supported $8.24 exactly', claim(r) === 824 && C(r).type === 'partial', C(r).type + ' ' + C(r).owedCents);
check('1c remaining $16.48 open', C(r).owedRange && C(r).owedRange[1] === 2472, JSON.stringify(C(r).owedRange));
r = SP.investigate(demo(), { dailyPaid: DP, deductions: DED, 'took:mon': 'worked', 'took:wed': 'worked', 'took:fri': 'worked' });
check('1d all three worked through: $24.72 supported', C(r).type === 'supported' && claim(r) === 2472, C(r).type + ' ' + C(r).owedCents);
r = SP.investigate(demo(), { dailyPaid: DP, deductions: DED, 'took:mon': 'worked', 'took:wed': 'took', 'took:fri': 'unsure' });
check('1e Mon worked, Wed took, Fri unsure: $8.24 supported, Fri open', claim(r) === 824 && C(r).owedRange && C(r).owedRange[1] === 1648, C(r).type + ' ' + C(r).owedCents + ' ' + JSON.stringify(C(r).owedRange));
r = SP.investigate(demo(), { dailyPaid: DP, deductions: DED, 'took:mon': 'took', 'took:wed': 'took', 'took:fri': 'took' });
check('1f all breaks taken: nothing owed, explained', C(r).type === 'supported' && claim(r) === 0, C(r).type + ' ' + C(r).owedCents);
r = SP.investigate(demo(), { dailyPaid: DP, deductions: '?,30,?,30', 'took:mon': 'worked' });
check('1g deduction size unknown on Monday: do not invent it', claim(r) === 0, C(r).type + ' ' + C(r).owedCents);
r = SP.investigate(demo('clock'), { dailyPaid: DP, deductions: DED, 'took:mon': 'worked', 'took:wed': 'worked', 'took:fri': 'worked' });
check('1h clock records + deductions: no double counting', claim(r) === 2472, C(r).type + ' ' + C(r).owedCents);

// ---- 2. bounded proof
var w = demo(); w.stub = { regHours: 20.5, otHours: 0, gross: 337.84 };   // Wed recorded 16:00-21:30 (5.5 h), paid 5.0; other days match
var noDed = { dailyPaid: '5,5,5,5.5', deductions: '0,0,0,30' };
function withEv(extra) { var e = {}; for (var k in noDed) e[k] = noDed[k]; for (var x in extra) e[x] = extra[x]; return e; }
r = SP.investigate(w, withEv({ 'proof:wed': { start: { kind: 'exact', t: '16:00' }, end: { kind: 'notAfter', t: '21:05' } } }));
check('2a "left by 9:05" bounds the claim, cannot support 30 min', claim(r) <= 3, C(r).type + ' ' + C(r).owedCents);
check('2a owed range at most 5 minutes', C(r).owedRange && C(r).owedRange[1] <= 140, JSON.stringify(C(r).owedRange));
r = SP.investigate(w, withEv({ 'proof:wed': { start: { kind: 'exact', t: '16:00' }, end: { kind: 'notBefore', t: '21:20' } } }));
check('2b "still working at 9:20" supports 20 of the 30 minutes', claim(r) === 549 && C(r).type === 'partial', C(r).type + ' ' + C(r).owedCents);
r = SP.investigate(w, withEv({ 'proof:wed': { start: { kind: 'unknown' }, end: { kind: 'exact', t: '21:30' } } }));
check('2c unknown start is never filled from the record', claim(r) <= 3, C(r).type + ' ' + C(r).owedCents);
r = SP.investigate(w, withEv({ 'proof:wed': { start: { kind: 'exact', t: '16:00' }, end: { kind: 'exact', t: '21:30' } } }));
check('2d exact proof both ends supports $8.24', C(r).type === 'supported' && claim(r) === 824, C(r).type + ' ' + C(r).owedCents);
r = SP.investigate(w, withEv({ 'proof:wed': { start: { kind: 'approx', t: '16:00', w: 10 }, end: { kind: 'approx', t: '21:30', w: 10 } } }));
check('2e approximate proof (±10) supports only the conservative 10 min', claim(r) === 275, C(r).type + ' ' + C(r).owedCents);

// ---- 3. schedule vs documented per day
var b = demo('schedule');
r = SP.investigate(b, { dailyPaid: DP, deductions: '0,0,0,30' });
check('3a schedule only: no claim', claim(r) <= 3, C(r).type);
r = SP.investigate(b, { dailyPaid: DP, deductions: '0,0,0,30', 'proof:mon': { start: { kind: 'exact', t: '16:00' }, end: { kind: 'exact', t: '20:30' } } });
check('3b one day corrected does not settle the others', C(r).type !== 'noGap' && !(C(r).type === 'supported' && claim(r) === 0), C(r).type);
r = SP.investigate(b, { dailyPaid: DP, deductions: '0,0,0,30', 'proof:mon': { start: { kind: 'exact', t: '16:00' }, end: { kind: 'exact', t: '20:30' } },
  'proof:wed': { start: { kind: 'exact', t: '16:00' }, end: { kind: 'exact', t: '21:00' } }, 'proof:fri': { start: { kind: 'exact', t: '17:00' }, end: { kind: 'exact', t: '21:30' } } });
check('3c all three corrected: pay matches', C(r).type === 'noGap', C(r).type + ' ' + C(r).text);

// ---- 4. stale evidence and validation
var d2 = demo(); d2.shifts.splice(1, 1);   // delete Wednesday
r = SP.investigate(d2, { 'took:wed': 'worked', 'took:mon': 'worked' });
check('4a evidence for a deleted shift is ignored', (r.ignoredEvidence || []).indexOf('took:wed') >= 0, JSON.stringify(r.ignoredEvidence));
function bad(mut, name) { var x = demo(); mut(x); var rr = SP.investigate(x, {}); check('4 validation: ' + name, rr.invalid === true && rr.errors && rr.errors.length > 0, rr.conclusion && rr.conclusion.type); }
bad(function (x) { x.shifts[0].out = '16:00'; }, 'equal in/out');
bad(function (x) { x.shifts.push({ id: 'dup', date: '2027-01-11', in: '16:00', out: '21:00' }); }, 'duplicate shift');
bad(function (x) { x.shifts.push({ id: 'ov', date: '2027-01-11', in: '20:00', out: '23:00' }); }, 'overlap');
bad(function (x) { x.shifts[0].breakMin = 300; }, 'break as long as the shift');
bad(function (x) { x.rate = 'abc'; }, 'invalid rate');
bad(function (x) { x.shifts = []; }, 'no shifts');
bad(function (x) { x.stub.gross = -5; }, 'negative gross');
bad(function (x) { x.shifts[0].in = '25:00'; }, 'impossible time');
var ok = SP.investigate(demo(), {}); check('4 valid demo is not flagged', !ok.invalid, JSON.stringify(ok.errors));
var on = demo(); on.shifts.push({ id: 'night', date: '2027-01-14', in: '22:00', out: '02:00' }); on.stub.regHours = 23.5; on.stub.gross = 387.28;
var rn = SP.investigate(on, {}); check('4 overnight shift accepted, 4 h', !rn.invalid && rn.observed.recordedMin === 1500, JSON.stringify(rn.errors) + ' ' + rn.observed.recordedMin);
var tp = demo(); tp.payType = 'tipped'; var rt = SP.investigate(tp, {}); check('4 tipped pay is flagged as unsupported', rt.conclusion.type === 'unsupported', rt.conclusion.type);

// ---- 5. questions
var ev = {}, n = 0, keys = [];
for (; n < 12; n++) { r = SP.investigate(demo(), ev); if (!r.next) break; keys.push(r.next.key); ev[r.next.key] = 'unavailable'; }
check('5a nothing available: stops within 6 questions', n <= 6, keys.join(','));
check('5a no repeated question', keys.length === Object.keys(keys.reduce(function (o, k) { o[k] = 1; return o; }, {})).length, keys.join(','));
r = SP.investigate(demo(), { dailyPaid: DP, deductions: DED });
check('5b after the timecard, ask about a specific day\u2019s break', r.next && /^took:/.test(r.next.key), r.next && r.next.key);
check('5c the timecard question also collects deductions', (function () { var q = SP.investigate(demo(), {}).next; return q && q.key === 'dailyPaid' && (q.alsoKeys || []).indexOf('deductions') >= 0; })(), '');
print('regress_v3: ' + pass + ' passed, ' + fail + ' failed');
