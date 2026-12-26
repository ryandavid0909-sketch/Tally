// jsc tests/commission_checks.js -- commission.js : the hourly-plus-commission check (fictional cases)
var file = (typeof arguments !== 'undefined' && arguments[0]) || 'commission.js'; load(file);
var C = TallyCommission, pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; print('FAIL ' + m); } }
function base(t, extra) { var o = { separate: true, hourlyLine: '360.00', commissionLine: '20.00', gross: '380.00', period: 'Jan 10\u201316', itemized: 'no',
  sales: [{ label: 'Paddle sale 1', amount: '10', timing: 'now' }, { label: 'Paddle sale 2', amount: '10', timing: 'now' }, { label: 'Membership', amount: '10', timing: t }] };
  for (var k in extra || {}) o[k] = extra[k]; return o; }
var all = function (r) { return r.requests.join(' '); };
var r = C.check(base('later'));
ok(r.state === 'agrees' && r.nowCents === 2000 && r.laterCents === 1000 && !r.requests.length && !r.named.length, 'membership next check: agrees, nothing to ask, no sale named');
r = C.check(base('now'));
ok(r.state === 'ask' && r.askCents === 1000 && !r.named.length && /sales included/.test(all(r)) && !/Membership\b(?! )/.test(all(r).replace('Paddle sale 1, Paddle sale 2 and Membership', '')), 'membership due now: $10 to ask about, breakdown requested, no single sale blamed');
r = C.check(base('unknown'));
ok(r.state === 'timing' && r.askCents === 0 && /when the commission for Membership pays out/.test(all(r)) && !/\$10/.test(all(r)), 'timing unknown: ask for the payout date, no $10 claim');
var it = base('now', { itemized: 'yes', complete: true }); it.sales[0].listed = it.sales[1].listed = true;
r = C.check(it); ok(r.state === 'ask' && r.named.join() === 'Membership' && /commission for Membership/.test(all(r)), 'complete itemized list leaving out the membership: it can be named');
it.complete = false; r = C.check(it); ok(r.named.length === 0, 'an itemized list not confirmed complete names nothing');
// equal-dollar ambiguity: $30 line, three $15 sales due now, no list
r = C.check({ separate: true, commissionLine: '30', sales: [{ label: 'A', amount: '15', timing: 'now' }, { label: 'B', amount: '15', timing: 'now' }, { label: 'C', amount: '15', timing: 'now' }] });
ok(r.state === 'ask' && r.askCents === 1500 && !r.named.length, 'equal-dollar sales: the gap is known, the sale is not');
// blank vs explicit zero
r = C.check({ separate: true, commissionLine: '', sales: [{ label: 'X', amount: '12', timing: 'now' }] });
ok(r.state === 'blank' && r.askCents === 0 && /whether commission/.test(all(r)), 'blank line: unknown, asks whether commission was included, no dollar claim');
r = C.check({ separate: true, commissionLine: '0', sales: [{ label: 'X', amount: '12', timing: 'now' }] });
ok(r.state === 'ask' && r.askCents === 1200, 'explicit $0 with a sale due now: $12 worth asking about');
// previous-period payout appearing now
r = C.check({ separate: true, commissionLine: '25', sales: [{ label: 'X', amount: '10', timing: 'now' }] });
ok(r.state === 'extra' && r.extraCents === 1500 && /which sales and pay period/.test(all(r)), 'more than expected: asks what it covers, never treats it as an offset');
// cannot separate
r = C.check({ separate: false, gross: '380', sales: [{ label: 'X', amount: '10', timing: 'now' }] });
ok(r.state === 'unseparated' && /separate lines/.test(all(r)) && r.askCents === 0, 'combined total only: asks for a breakdown, no comparison');
// lines that do not add up
r = C.check({ separate: true, hourlyLine: '350', commissionLine: '20', gross: '380', sales: [] });
ok(r.state === 'mismatch', 'hourly + commission != gross: asks for the breakdown');
// overtime: scope limited
r = C.check(base('later', { overtime: true }));
ok(r.overtime && /overtime rate/.test(all(r)) && /doesn\u2019t check overtime/.test(r.scope), 'overtime: no whole-paycheck answer, asks how commission entered the overtime rate');
// return with uncertain eligibility stays open
r = C.check({ separate: true, commissionLine: '10', sales: [{ label: 'Paddle', amount: '10', timing: 'now' }, { label: 'Returned paddle', amount: '10', timing: 'unknown' }] });
ok(r.state === 'timing' && r.askCents === 0, 'returned sale with unclear eligibility: open, not owed');
// partial payment
r = C.check({ separate: true, commissionLine: '15', sales: [{ label: 'A', amount: '10', timing: 'now' }, { label: 'B', amount: '10', timing: 'now' }] });
ok(r.state === 'ask' && r.askCents === 500 && !r.named.length, 'partial payment: $5 to ask about, no sale named');
// duplicates warned, not silently merged
r = C.check({ separate: true, commissionLine: '20', sales: [{ label: 'Paddle', amount: '10', timing: 'now' }, { label: 'Paddle', amount: '10', timing: 'now' }] });
ok(r.state === 'duplicate' && r.warnings.length === 1 && !r.requests.length && r.askCents === 0, 'duplicate entry: amounts and requests held until it is resolved');
r = C.check({ separate: true, commissionLine: '20', sales: [{ label: 'Paddle', amount: '10', timing: 'now' }, { label: 'Paddle', amount: '10', timing: 'now' }, { label: 'Mug', amount: '10', timing: 'now' }] });
ok(r.state === 'duplicate' && r.askCents === 0, 'duplicate plus a real gap: still no $ claim until the duplicate is resolved');
r = C.check({ separate: true, commissionLine: '40', linePeriod: 'earlier', sales: [{ label: 'Jan 20 sale', amount: '40', timing: 'now' }] });
ok(r.state === 'otherPeriod' && /earlier period/.test(all(r)) && r.state !== 'agrees', 'a line the stub marks as an earlier period is not called a match for this period');
// bad input
r = C.check({ separate: true, commissionLine: '2O.00', sales: [] }); ok(r.state === 'invalid', 'typo in an amount is rejected, not guessed');
r = C.check({ separate: true, commissionLine: '20.005', sales: [] }); ok(r.state === 'invalid', 'fractions of a cent rejected');
// itemized list that does not add up cannot be relied on
it = base('now', { itemized: 'yes', complete: true }); it.sales[0].listed = true; r = C.check(it);
ok(!r.named.length && r.warnings.length, 'a list that does not add up to the line names nothing');
// the plain total-difference rule, for comparison
var naive = function (o) { return C.cents(o.commissionLine) - o.sales.filter(function (s) { return s.timing !== 'later'; }).reduce(function (n, s) { return n + C.cents(s.amount); }, 0); };
ok(naive(base('unknown')) === -1000 && C.check(base('unknown')).askCents === 0, 'plain subtraction would claim $10 missing when timing is unknown; Tally asks for the date instead');
print('RESULT ' + pass + ' passed, ' + fail + ' failed');
