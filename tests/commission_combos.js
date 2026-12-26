// Generated combination checks for the commission check. Run: jsc tests/commission_combos.js -- commission.js
// These are machine-generated input combinations, not user tests. Each combination is run through check() and describe(),
// and the words a worker would read (heading, explanation, the note shown when there is no draft, and the drafted questions)
// are tested against properties computed here from the inputs alone, without reusing the module's decision tree.
var CARGS = typeof arguments !== 'undefined' ? arguments : [];
(function () {
  var g = typeof window !== 'undefined' ? window : this;
  if (!g.TallyCommission && typeof load === 'function') load(CARGS[0] || 'commission.js');
  var T = g.TallyCommission, n = 0, bad = {}, examples = {};
  function fail(rule, inp, r, d, why) { bad[rule] = (bad[rule] || 0) + 1; if (!examples[rule]) examples[rule] = why + '\n    input: ' + JSON.stringify(inp) + '\n    head: ' + d.head + '\n    why: ' + d.why + '\n    idle: ' + d.idle + '\n    asks: ' + r.requests.join(' | '); }
  function cents(t) { return Math.round(parseFloat(t.replace(/[$,]/g, '')) * 100); }
  function amounts(t) { return (t.match(/\$[\d,]+\.\d\d/g) || []).map(cents); }
  var BANNED_FOR_UNKNOWN = /expected on a later check|expected later|paid early|which you expected on this check|expected on this check|due later|due now|expected now/;
  var TIMINGS = ['now', 'later', 'unknown'], AMTS = [1000, 2000];
  function salesSets() {
    var out = [];
    (function rec(k, acc) {
      if (acc.length) out.push(acc.slice());
      if (acc.length === 3) return;
      TIMINGS.forEach(function (t) { [0, 1].forEach(function (l) { AMTS.forEach(function (a) { acc.push({ t: t, l: l, a: a }); rec(k + 1, acc); acc.pop(); }); }); });
    })(0, []);
    return out;
  }
  var sets = salesSets();
  sets.forEach(function (ss) {
    var sales = ss.map(function (x, i) { return { label: 'Sale' + (i + 1), amount: (x.a / 100).toFixed(2), timing: x.t, listed: !!x.l }; });
    var nowSum = 0, listedSum = 0, unk = [], nowUnlisted = [];
    ss.forEach(function (x, i) { if (x.t === 'now') nowSum += x.a; if (x.l) listedSum += x.a; if (x.t === 'unknown') unk.push('Sale' + (i + 1)); if (x.t === 'now' && !x.l) nowUnlisted.push('Sale' + (i + 1)); });
    var lines = { blank: null }; [0, nowSum, nowSum - 1000, nowSum + 1000, listedSum, 3000].forEach(function (v) { if (v >= 0) lines['c' + v] = v; });
    [['no', false], ['yes', false], ['yes', true]].forEach(function (ic) {
      Object.keys(lines).forEach(function (lk) {
        [false, true].forEach(function (ot) {
          ['', 'earlier'].forEach(function (lp) {
            if (lp && (ot || ic[0] === 'yes')) return;   // the earlier-period path is the same whatever comes after it
            var L = lines[lk], inp = { separate: true, hourlyLine: '360.00', commissionLine: L == null ? '' : (L / 100).toFixed(2), gross: L == null ? '360.00' : ((36000 + L) / 100).toFixed(2), sales: sales, itemized: ic[0], complete: ic[1], overtime: ot, linePeriod: lp };
            var r = T.check(inp), d = T.describe(r); n++;
            var all = [d.head, d.why, d.idle || ''].concat(r.requests).join(' ');
            // 1. every stated equality is numerically true
            var eq = all.match(/\$[\d,]+\.\d\d[^.?]*?\b(?:equals|matches)\b[^.?]*?\$[\d,]+\.\d\d/g) || [];
            eq.forEach(function (s) { var a = amounts(s); if (a[0] !== a[a.length - 1]) fail('1 equality is true', inp, r, d, 'false equality: ' + s); });
            (all.match(/You expected \$[\d,]+\.\d\d on this check and received \$[\d,]+\.\d\d/g) || []).forEach(function (s) { var a = amounts(s); if (a[0] !== a[1]) fail('1 equality is true', inp, r, d, 'received vs expected: ' + s); });
            (all.match(/\$[\d,]+\.\d\d you (?:expect|expected|know is due)[^.]*?(?:on this check|now)/g) || []).forEach(function (s) { if (amounts(s)[0] !== nowSum) fail('1 equality is true', inp, r, d, 'amount said to be due now is ' + amounts(s)[0] + ', inputs say ' + nowSum + ': ' + s); });
            if (/matches the listed sales|matches payroll\u2019s list|listed sales add up to the \$/.test(all) && L !== listedSum) fail('1 equality is true', inp, r, d, 'says the line matches the list, but line ' + L + ' vs listed ' + listedSum);
            if (/^The total matches/.test(d.head) && L !== nowSum) fail('1 equality is true', inp, r, d, 'total-matches heading with line ' + L + ' vs due now ' + nowSum);
            // 2. unknown timing is never described as now, later or early
            unk.forEach(function (lab) {
              var re = new RegExp(lab + '(?!\\d)', 'g'), m;
              while ((m = re.exec(all))) {
                var sentStart = Math.max(all.lastIndexOf('. ', m.index), all.lastIndexOf('? ', m.index)) + 1, before = all.slice(Math.max(sentStart, m.index - 45), m.index);
                var parts = all.slice(m.index + lab.length).split(/[.?;]/)[0].split(','), after = parts[0] + (parts.length > 1 && !/Sale\d/.test(parts[1]) ? ',' + parts[1] : '');   // the label's own clause and the descriptive clause after it
                if (BANNED_FOR_UNKNOWN.test(before.replace(/.*\)\s*/, '')) && /\($/.test(before.trim()) || BANNED_FOR_UNKNOWN.test(after)) fail('2 unknown timing stays unknown', inp, r, d, lab + ' (unknown timing) described with: "' + before + lab + after + '"');
              }
            });
            // 3. never call a sale missing from an incomplete list
            if (ic[0] === 'yes' && !ic[1] && (/leaves out|doesn\u2019t include|not on the complete list/.test(all) || r.named.length)) fail('3 no missing sale from an incomplete list', inp, r, d, 'names a missing sale without a complete list');
            // 4. contradictory or unfinished records never get an all-clear
            var allClear = /Nothing to ask/.test(d.idle || '') || /agrees|matches payroll/.test(d.head);
            var conflict = ic[0] === 'yes' && L != null && !lp && (listedSum !== L && (listedSum > 0 || L > 0));
            var missingNow = ic[0] === 'yes' && ic[1] && L != null && !lp && listedSum === L && nowUnlisted.length;
            if ((conflict || missingNow || (ic[0] === 'yes' && !ic[1] && L != null && !lp)) && allClear) fail('4 no all-clear over conflicting or unfinished records', inp, r, d, conflict ? 'listed ' + listedSum + ' vs line ' + L : missingNow ? 'sale due now not on the complete list: ' + nowUnlisted : 'list not confirmed complete');
            if (ic[0] === 'no' && L != null && !lp && L < nowSum && allClear) fail('4 no all-clear over conflicting or unfinished records', inp, r, d, 'line below what is due now');
            // 5. no unsupported amount in the draft
            var okAmts = [L, 36000, 36000 + (L || 0), listedSum, nowSum];
            r.requests.forEach(function (q) { amounts(q).forEach(function (a) { if (okAmts.indexOf(a) < 0) fail('5 no unsupported amount in the draft', inp, r, d, 'draft amount ' + a + ' in: ' + q); }); if (/\bowe[sd]?\b/i.test(q)) fail('5 no unsupported amount in the draft', inp, r, d, 'draft claims money is owed: ' + q); });
            if (L == null && r.requests.some(function (q) { return amounts(q).length; })) fail('5 no unsupported amount in the draft', inp, r, d, 'blank line but the draft quotes an amount');
            // 6. amounts to ask about are the gap between what is due now and the line
            var hm = /\u00b7 (\$[\d,]+\.\d\d)/.exec(d.head);
            if (hm && (cents(hm[1]) !== nowSum - L || nowSum - L <= 0)) fail('6 totals are consistent', inp, r, d, 'asks about ' + cents(hm[1]) + ' but due now ' + nowSum + ' minus line ' + L + ' is ' + (nowSum - L));
            // 8. waiting for input is not reassurance
            if ((r.state === 'pickListed' || r.state === 'nothing' || r.state === 'duplicate' || r.state === 'invalid') && /Nothing to ask/.test(d.idle || '')) fail('8 waiting is not reassurance', inp, r, d, 'state ' + r.state + ' says nothing to ask');
            if (!r.requests.length && !d.idle && r.state !== 'invalid') fail('8 waiting is not reassurance', inp, r, d, 'no draft and no explanation of why');
          });
        });
      });
    });
  });
  var rules = Object.keys(bad), msg = n + ' generated combinations, ' + (rules.length ? rules.map(function (k) { return k + ': ' + bad[k] + ' failing'; }).join('; ') : 'every property held');
  rules.forEach(function (k) { msg += '\n  example for ' + k + ': ' + examples[k]; });
  if (typeof print === 'function') print(msg); else console.log(msg);
  g.COMBO_RESULT = { n: n, failures: bad };
})();
