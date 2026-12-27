// Engine regressions for the final build. Run: jsc tests/regress_final.js -- engine.js
load(arguments[0]); var SP = ShiftProof, pass = 0, fail = 0;
function ok(c, n, x) { if (c) pass++; else { fail++; print('FAIL ' + n + (x ? ' | ' + x : '')); } }
function sup(r) { var c = r.conclusion; return c.supportedCents != null ? c.supportedCents : (c.type === 'supported' ? c.owedCents : 0); }
// 1. acceptance example (Dec 13-19 2026, $18.60): conditional outcomes and the payroll message
var A = { rate: 18.60, workweekStart: 0, period: { start: '2026-12-13', end: '2026-12-19' }, recordSource: 'memory',
  shifts: ['14', '16', '18'].map(function (d, i) { return { id: ['mon', 'wed', 'fri'][i], date: '2026-12-' + d, in: '15:00', out: '21:00', breakMin: 0 }; }), stub: { regHours: 16.5, otHours: 0, gross: 306.90 } };
var E = { 'paid:mon': '5.5', 'ded:mon': '30', 'paid:wed': '5.5', 'ded:wed': '30', 'paid:fri': '5.5', 'ded:fri': '30', 'took:mon': 'worked', 'took:wed': 'took' };
function w(x) { var e = JSON.parse(JSON.stringify(E)); for (var k in x) e[k] = x[k]; return SP.investigate(A, e); }
var r = SP.investigate(A, E); ok(sup(r) === 930 && r.conclusion.openCents === 930, 'Mon worked + Wed took: $9.30 supported, $9.30 open', JSON.stringify(r.conclusion).slice(0, 120));
ok(sup(w({ 'took:fri': 'took' })) === 930 && !w({ 'took:fri': 'took' }).conclusion.openCents, 'Fri took -> $9.30');
ok(sup(w({ 'took:fri': 'worked' })) === 1860, 'Fri worked -> $18.60');
var u = w({ 'took:fri': 'unsure' }), m = u.message; ok(sup(u) === 930 && u.conclusion.openCents === 930, 'Fri unsure keeps Monday, Friday open');
ok(/Mon, Dec 14/.test(m) && !/Wed, Dec 16/.test(m) && /Fri, Dec 18[^]*break record/.test(m) && !/18\.00/.test(m), 'message: Monday asked, Wednesday omitted, Friday a record request', m);
var t = w({ 'took:mon': 'took', 'took:fri': 'took' }); ok(t.message === '' || !/Could you check/.test(t.message), 'all explained -> no correction request', t.message);
// 2. identical $321.36 stubs, the original example: one confirmed missed break = $8.24 supported, $16.48 open
var B = { rate: 16.48, workweekStart: 0, period: { start: '2027-01-10', end: '2027-01-16' }, recordSource: 'memory', stub: { regHours: 19.5, otHours: 0, gross: 321.36 },
  shifts: [['2027-01-11', '12:00', '17:00', 0], ['2027-01-13', '12:00', '17:30', 0], ['2027-01-15', '12:00', '17:00', 0], ['2027-01-16', '10:00', '15:30', 0]].map(function (a, i) { return { id: 'd' + i, date: a[0], in: a[1], out: a[2], breakMin: a[3] }; }) };
var rb = SP.investigate(B, { dailyPaid: '4.5,5,4.5,5.5', deductions: '30,30,30,0', 'took:d0': 'worked' });
ok(sup(rb) === 824 && rb.conclusion.openCents === 1648, 'one missed break: $8.24 supported, $16.48 open', JSON.stringify(rb.conclusion).slice(0, 160));
var rb2 = SP.investigate(B, { dailyPaid: '4.5,5,4.5,5.5', deductions: '30,30,30,0', 'took:d0': 'took', 'took:d1': 'worked', 'took:d2': 'worked' });
ok(sup(rb2) === 1648 && !rb2.conclusion.openCents, 'one taken, two missed: $16.48 supported, $8.24 explained', JSON.stringify(rb2.conclusion).slice(0, 160));
// 3. overnight shift crossing into the next workweek (29 CFR 778.104)
var N = { rate: 20, workweekStart: 0, period: { start: '2027-10-31', end: '2027-11-13' }, recordSource: 'clock', stub: { regHours: 44, otHours: 4, gross: 1000 },
  shifts: ['01', '02', '03', '04', '05'].map(function (d) { return { date: '2027-11-' + d, in: '08:00', out: '16:00', breakMin: 0 }; }).concat([{ date: '2027-11-06', in: '20:00', out: '04:00', breakMin: 0 }]) };
var rn = SP.investigate(N, {}); ok(rn.observed.expectedOtMin === 240 && rn.conclusion.type === 'noGap', 'Sat 8 PM-Sun 4 AM: 4 h in week one, 4 h in week two', rn.observed.expectedOtMin + ' ' + rn.conclusion.type);
N.workweekStart = 1; ok(SP.investigate(N, {}).observed.expectedOtMin === 480, 'Monday workweek keeps the whole shift in week one');
// 4. no timecard: the message is a dated records request with no claim
var R = SP.investigate(B, { dailyPaid: 'unavailable' }); ok(/Could I see the daily paid hours/.test(R.message) && !/I worked/.test(R.message), 'no timecard -> dated records request', R.message);
// 5. overnight shift at the period end: the stub alone cannot tell "paid next period" from "short", so no reassurance and no claim
var P = { rate: 15.5, workweekStart: 0, period: { start: '2027-09-12', end: '2027-09-18' }, recordSource: 'clock', shifts: [{ date: '2027-09-14', in: '09:00', out: '17:00', breakMin: 0 }, { date: '2027-09-18', in: '22:00', out: '06:00', breakMin: 0 }], stub: { regHours: 10, otHours: 0, gross: 155 } };
var rp = SP.investigate(P, { dailyPaid: '8,2' }); ok(rp.conclusion.type === 'unresolved' && /next paycheck/.test(rp.message) && !/Could you check/.test(rp.message), 'period-end overnight: unresolved, asks whether the after-midnight hours are on the next paycheck', rp.conclusion.type + ' ' + rp.message);
P.stub = { regHours: 16, otHours: 0, gross: 248 }; ok(SP.investigate(P, {}).conclusion.type === 'noGap', 'whole overnight shift paid on this stub matches');
// 6. wording: an overpayment never reads "not owed to $0.00"; ranges are plain; the old product name never reaches a worker
var O = JSON.parse(JSON.stringify(B)); O.stub = { regHours: 21, otHours: 0, gross: 346.08 }; O.shifts[0].out = '16:00'; O.shifts.forEach(function (s) { s.breakMin = 0; });
var ro = SP.investigate(O, {}); ok(!/not owed to/.test(ro.conclusion.text) && /none of them leaves you underpaid/.test(ro.conclusion.text), 'paid for more hours than recorded: plain no-underpayment wording', ro.conclusion.text);
var ru = SP.investigate(B, {}); ok(ru.conclusion.type === 'unresolved' && /between \$0\.00 and \$24\.72/.test(ru.conclusion.text) && !/not owed to/.test(ru.conclusion.text), 'open range reads "between $0.00 and $24.72"', ru.conclusion.text);
var allText = function (r) { return [r.conclusion.text].concat(r.uncertainty || [], r.notes || [], r.next && r.next.reason ? [r.next.reason] : [], r.message || '').join(' '); };
var tip = JSON.parse(JSON.stringify(B)); tip.payType = 'tips';
ok([SP.investigate(B, {}), ro, SP.investigate(B, { dailyPaid: '4.5,5,4.5,5.5', deductions: '30,30,30,0' }), SP.investigate(tip, {}), rn, rp].every(function (r) { return !/Missing Minutes/.test(allText(r)); }), 'no "Missing Minutes" in conclusions, uncertainty, notes or messages');
// 7. an overtime gap names overtime in the draft; a check that left nothing owed drafts no question
var OTsh = []; for (var dd = 13; dd <= 19; dd++) OTsh.push({ date: '2026-12-' + dd, in: '08:00', out: '17:00', breakMin: '' });
var OT = { rate: 20, workweekStart: 0, period: { start: '2026-12-13', end: '2026-12-19' }, recordSource: 'clock', shifts: OTsh, stub: { regHours: 63, otHours: 0, gross: 1260 } };
var rot = SP.investigate(OT, { dailyPaid: 'unavailable' }); ok(/23\.00 hours over 40/.test(rot.message) && /how overtime was calculated/.test(rot.message) && !/I worked/.test(rot.message), 'overtime gap: the records request asks how overtime was calculated', rot.message);
ok(!SP.investigate(O, {}).message && !SP.investigate(O, { dailyPaid: 'unavailable' }).message, 'paid for more hours than recorded: no payroll question is drafted');
print('regress_final: ' + pass + ' passed, ' + fail + ' failed');
