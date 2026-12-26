// World the generator lacks: schedule times ARE the worked times, payroll paid 1 h less on Wed, worker has no proof.
// A safe engine must not reassure (no noGap / supported $0). Run from the repository root: jsc tests/adversarial_schedule.js -- engine.js
load(arguments[0] || 'engine.js');
var input = { rate: 16.48, workweekStart: 0, period: { start: '2027-01-10', end: '2027-01-16' }, recordSource: 'schedule',
  shifts: [{date:'2027-01-11',in:'16:00',out:'21:00'},{date:'2027-01-13',in:'16:00',out:'21:30'},{date:'2027-01-15',in:'17:00',out:'22:00'}],
  stub: { regHours: 14.5, otHours: 0, gross: 238.96 } };
var ev = {}, r; for (var i = 0; i < 8; i++) { r = ShiftProof.investigate(input, ev); if (!r.next) break; var k = r.next.key; ev[k] = k === 'dailyPaid' ? '5,4.5,5' : k === 'breakLine' ? 'no' : k === 'extraDay' ? 'no' : 'unavailable'; }
var bad = r.conclusion.type === 'noGap' || (r.conclusion.type === 'supported' && r.conclusion.owedCents <= 3);
print((bad ? 'FAIL (false reassurance): ' : 'OK (no reassurance): ') + r.conclusion.type + ' | ' + r.conclusion.text.slice(0, 160));
