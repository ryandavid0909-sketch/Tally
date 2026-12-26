// Commission logic checks. Run: jsc tests/commission_checks.js -- commission.js  (or load in a browser after commission.js)
var CARGS = typeof arguments !== 'undefined' ? arguments : [];
(function () {
  var g = typeof window !== 'undefined' ? window : this;
  if (!g.TallyCommission && typeof load === 'function') load(CARGS[0] || 'commission.js');
  var T = g.TallyCommission; if (!T.parseMoney) T.parseMoney = function (v) { var r = T.check({ separate: true, commissionLine: v, sales: [] }); return r.state === 'invalid' ? { kind: 'invalid', cents: null, msg: r.errors[0].msg } : { kind: r.paidCents === 0 ? 'zero' : r.paidCents == null ? 'blank' : 'ok', cents: r.paidCents == null ? null : r.paidCents, msg: '' }; };   // older builds had no shared parser
  var pass = 0, fail = 0, out = [];
  function ok(c, m) { if (typeof c === 'function') { try { c = c(); } catch (e) { c = false; m += ' [threw ' + e.message + ']'; } } if (c) pass++; else { fail++; out.push('FAIL ' + m); } }
  function S(l, a, t, x) { return { label: l, amount: a, timing: t, listed: !!x }; }
  function base(o) { var b = { separate: true, hourlyLine: '360.00', commissionLine: '20.00', gross: '380.00', sales: [S('Paddle 1', '10.00', 'now'), S('Paddle 2', '10.00', 'now'), S('Membership', '10.00', 'later')], itemized: 'no', complete: false }; for (var k in o) b[k] = o[k]; return b; }
  function all(r) { return JSON.stringify(r); }
  // the four brief states
  ok(T.check(base()).state === 'agrees', 'membership later: agrees');
  var r = T.check(base({ sales: [S('Paddle 1', '10.00', 'now'), S('Paddle 2', '10.00', 'now'), S('Membership', '10.00', 'now')] }));
  ok(r.state === 'ask' && r.askCents === 1000 && !r.named.length, 'membership now: $10, no sale named');
  r = T.check(base({ sales: [S('Paddle 1', '10.00', 'now'), S('Paddle 2', '10.00', 'now'), S('Membership', '10.00', 'unknown')] }));
  ok(r.state === 'timing' && /when the commission for Membership/.test(r.requests.join(' ')), 'unknown: ask the date');
  r = T.check(base({ itemized: 'yes', complete: true, sales: [S('Paddle 1', '10.00', 'now', 1), S('Paddle 2', '10.00', 'now', 1), S('Membership', '10.00', 'now')] }));
  ok(r.state === 'ask' && r.named[0] === 'Membership' && r.askCents === 1000, 'complete list: membership named');
  // money parsing: never reinterpret (review bug A)
  [['10,00', 'period for cents'], ['1,2', 'period for cents'], ['1,,0', 'Commas only'], ['12,34.50', 'Commas only'], [',20', 'Commas only'], ['20,', 'Commas only'], ['10.005', 'two decimal'], ['-5', 'minus'], ['(5.00)', 'minus'], ['$-5', 'minus'], ['abc', 'digits only'], ['1e3', 'digits only'], ['10 00', 'digits only'], ['1000000', 'above'], ['1,000,000.00', 'above'], ['USD 10', 'digits only']].forEach(function (c) {
    var p = T.parseMoney(c[0]); ok(p.kind === 'invalid' && p.cents === null && new RegExp(c[1]).test(p.msg), 'rejects ' + c[0] + ' (' + p.msg + ')');
  });
  [['10.00', 1000], ['10', 1000], ['10.5', 1050], [' $10.00 ', 1000], ['$ 10', 1000], ['1,000.00', 100000], ['999,999.99', 99999999], ['0', 0], ['0.00', 0], ['.50', null]].forEach(function (c) {
    var p = T.parseMoney(c[0]); ok(p.cents === c[1], 'parses ' + JSON.stringify(c[0]) + ' -> ' + p.cents);
  });
  ok(T.parseMoney('').kind === 'blank' && T.parseMoney('   ').kind === 'blank', 'blank is blank');
  ok(T.parseMoney('0').kind === 'zero', 'zero is zero');
  ok(T.parseMoney('0', { positive: true }).kind === 'invalid', 'a sale of $0 is rejected');
  r = T.check(base({ sales: [S('Paddle 01', '10,00', 'now')] }));
  ok(r.state === 'invalid' && r.askCents === 0 && !r.requests.length && !/1,000|980/.test(all(r)), 'bug A: 10,00 never becomes $1,000 or $980');
  ok(function () { return r.errors[0].field === 'sale:0' && /Use a period for cents, like 10\.00/.test(r.errors[0].msg); }, 'bug A: guidance names the field and the fix');
  r = T.check(base({ commissionLine: '2,0' })); ok(r.state === 'invalid' && r.errors[0].field === 'commissionLine', 'malformed line rejected');
  r = T.check(base({ commissionLine: '0', gross: '360.00' })); ok(r.state === 'ask' && r.askCents === 2000, 'explicit $0 line is a value, not blank');
  r = T.check(base({ commissionLine: '' })); ok(r.state === 'blank', 'blank line stays blank');
  // matching totals, different sales (review bug B)
  var B = base({ itemized: 'yes', complete: true, sales: [S('Paddle, Jan 12', '10.00', 'now', 1), S('Paddle, Jan 14', '10.00', 'now'), S('Membership, Jan 15', '10.00', 'later', 1)] });
  r = T.check(B);
  ok(r.state === 'salesDiffer', 'bug B: totals match but sales differ (' + r.state + ')');
  ok(function () { return r.absentLabels[0] === 'Paddle, Jan 14' && r.earlyLabels[0] === 'Membership, Jan 15'; }, 'bug B: names the absent and early sales');
  ok(function () { return /paid early, and when the Paddle, Jan 14 commission will be included/.test(r.requests[0]) && r.askCents === 0 && !/owed|owe /i.test(r.requests.join(' ')); }, 'bug B: neutral question, no amount claimed');
  B.complete = false; r = T.check(B); ok(function () { return r.state === 'incomplete' && /full list/.test(r.requests[0]) && !r.named.length && !(r.absentLabels || []).length; }, 'incomplete list: ask for the full list, name nothing missing');
  // records conflict before any all-clear
  r = T.check(base({ itemized: 'yes', complete: true, sales: [S('Paddle 1', '20.00', 'now', 1)], commissionLine: '25.00', gross: '385.00' }));
  ok(function () { return r.state === 'conflict' && /add up to \$20\.00/.test(r.requests[0]); }, 'listed sum != line: conflict');
  r = T.check(base({ itemized: 'yes', complete: true, sales: [S('Paddle 1', '25.00', 'now', 1)] }));
  ok(r.state === 'conflict', 'listed $25 vs line $20: conflict, not agrees');
  r = T.check(base({ itemized: 'yes', complete: true, sales: [S('Paddle 1', '20.00', 'now')] }));
  ok(r.state === 'pickListed' && !r.requests.length, 'itemized with nothing ticked: no conclusion');
  // stale evidence (review bug C): the logic reads only what is passed in
  var Cs = base({ itemized: 'yes', complete: true, sales: [S('Paddle 01', '20.00', 'now', 1)] });
  ok(T.check(Cs).state === 'agrees', 'bug C start: agrees');
  Cs.sales[0].amount = '25.00'; ok(T.check(Cs).state === 'conflict', 'bug C: $25 listed vs $20 line is a conflict');
  Cs.sales[0].amount = '20.00'; r = T.check(Cs); ok(function () { return r.state === 'agrees' && r.listedCents === 2000; }, 'bug C: back to $20 agrees with $20 listed');
  // early alone, unknown listed, open timing
  r = T.check(base({ itemized: 'yes', complete: true, commissionLine: '30.00', gross: '390.00', sales: [S('Paddle 1', '10.00', 'now', 1), S('Paddle 2', '10.00', 'now', 1), S('Membership', '10.00', 'later', 1)] }));
  ok(function () { return r.state === 'early' && /paid on this check, and which period/.test(r.requests[0]); }, 'later sale listed: early, asked neutrally');
  r = T.check(base({ itemized: 'yes', complete: true, commissionLine: '10.00', gross: '370.00', sales: [S('A', '20.00', 'now'), S('B', '10.00', 'unknown', 1)] }));
  ok(function () { return r.state === 'salesDifferTotal' && r.absentLabels[0] === 'A' && r.askCents === 0; }, 'absent A with unknown B listed: names A as not listed, claims no amount');
  // other guards
  ok(T.check(base({ sales: [] })).state === 'nothing', 'no sales: nothing to compare');
  r = T.check(base({ sales: [S('Paddle', '10.00', 'now'), S('Paddle', '10.00', 'now')] })); ok(r.state === 'duplicate' && !r.requests.length, 'duplicate held');
  r = T.check(base({ overtime: true })); ok(r.overtime && /overtime rate/.test(r.requests.join(' ')), 'overtime adds a question');
  ok(/whether overtime applies to this pay period and, if so,/.test(r.requests.join(' ')) && !/period included overtime/i.test(r.requests.join(' ')), 'overtime question is conditional: the worker may only be unsure of the workweek');
  r = T.check(base({ separate: false })); ok(r.state === 'unseparated', 'one total: no check');
  r = T.check(base({ gross: '390.00' })); ok(r.state === 'mismatch', 'lines that don\u2019t add up');
  r = T.check(base({ hourlyLine: '' })); ok(function () { return r.warnings.some(function (w) { return /didn\u2019t run/.test(w); }); }, 'missing hourly line: says the add-up check didn\u2019t run');
  r = T.check(base({ sales: [S('Paddle 1', '10.00', 'now'), S('Paddle 2', '10.00', 'now'), S('Membership', '10.00', 'now')], commissionLine: '10.00', gross: '370.00' }));
  ok(!/\$360|hourly pay is/i.test(r.requests.join(' ')), 'never nets against hourly pay');
  var msg = pass + ' passed, ' + fail + ' failed' + (out.length ? '\n' + out.join('\n') : '');
  if (typeof print === 'function') print(msg); else if (typeof console !== 'undefined') console.log(msg);
  g.COMMISSION_RESULT = { pass: pass, fail: fail, failures: out };
})();
