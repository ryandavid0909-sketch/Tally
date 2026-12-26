/* Tally commission check. A narrow, pure comparison of ONE commission line on an hourly paycheck with the
   payouts the worker expects under their own plan. Integer cents throughout. It never calculates a legal
   commission entitlement, never settles overtime that a commission can change (29 CFR 778.117-778.120),
   never nets commission against hourly pay, and never lets a matching total override sale-level evidence.

   Accepted money format (shared with the hourly form): optional spaces, one optional leading "$", digits,
   optional thousands commas in groups of three (1,250.00), optional period with one or two decimals.
   Maximum $999,999.99. No minus signs or parentheses. "10,00", "1,2" and "1,,0" are rejected, never
   reinterpreted. Blank means "not entered"; 0 means an explicit zero. */
(function (g) {
  'use strict';
  var MAX = 99999999;
  function parseMoney(v, opt) {
    opt = opt || {};
    var raw = v == null ? '' : String(v), s = raw.replace(/^\s+|\s+$/g, '');
    if (s === '') return { kind: 'blank', cents: null };
    var bad = function (msg) { return { kind: 'invalid', cents: null, msg: msg, raw: raw }; };
    if (/^[-\u2212(]|\)$/.test(s) || /^\$\s*[-\u2212]/.test(s)) return bad('Enter the amount without a minus sign or brackets.');
    if (s.charAt(0) === '$') s = s.slice(1).replace(/^\s+/, '');
    if (/^\d+,\d{1,2}$/.test(s)) return bad('Use a period for cents, like ' + s.split(',')[0] + '.' + (s.split(',')[1] + '0').slice(0, 2) + '. Commas only go between thousands, like 1,250.00.');
    if (/,/.test(s) && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return bad('Commas only go between thousands, like 1,250.00.');
    if (/^\d[\d,]*\.\d{3,}$/.test(s)) return bad('Use at most two decimal places, like 10.25.');
    if (!/^(\d{1,6}|\d{1,3},\d{3})(\.\d{1,2})?$/.test(s)) return /^\d{7,}|^\d{1,3}(,\d{3}){2,}/.test(s) ? bad('Amounts above $999,999.99 aren\u2019t supported.') : bad('Use digits only, like 20.00.');
    var p = s.replace(/,/g, '').split('.'), c = +p[0] * 100 + (p[1] ? +(p[1] + '0').slice(0, 2) : 0);
    if (c > MAX) return bad('Amounts above $999,999.99 aren\u2019t supported.');
    if (opt.positive && c === 0) return bad('Enter an amount above $0.00.');
    return { kind: c === 0 ? 'zero' : 'ok', cents: c, normalized: (c / 100).toFixed(2) };
  }
  function M(c) { var n = Math.abs(c); return (c < 0 ? '-' : '') + '$' + Math.floor(n / 100).toLocaleString('en-US') + '.' + ('0' + n % 100).slice(-2); }
  function list(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function sum(a) { return a.reduce(function (n, s) { return n + s.c; }, 0); }
  function labels(a) { return a.map(function (s) { return s.label; }); }
  var TIMING = { now: 1, later: 1, unknown: 1 };

  function check(inp) {
    inp = inp || {};
    var out = { state: '', errors: [], warnings: [], requests: [], named: [], askCents: 0, extraCents: 0, sales: [],
      scope: 'This compares the commission line only. It does not check your hourly pay or say what you are legally owed.' };
    var pl = parseMoney(inp.commissionLine), ph = parseMoney(inp.hourlyLine), pg = parseMoney(inp.gross);
    [['commissionLine', pl, 'Commission line'], ['hourlyLine', ph, 'Hourly pay line'], ['gross', pg, 'Gross pay']].forEach(function (x) { if (x[1].kind === 'invalid') out.errors.push({ field: x[0], msg: x[2] + ': ' + x[1].msg }); });
    var sales = (inp.sales || []).map(function (s, i) {
      var pa = parseMoney(s.amount, { positive: true }), lab = String(s.label || '').trim();
      if (pa.kind === 'invalid') out.errors.push({ field: 'sale:' + i, msg: (lab || 'Sale ' + (i + 1)) + ': ' + pa.msg });
      else if (pa.kind === 'blank') out.errors.push({ field: 'sale:' + i, msg: 'Enter the commission you expect for ' + (lab ? '\u201c' + lab + '\u201d' : 'sale ' + (i + 1)) + ', like 10.00.' });
      return { i: i, id: s.id != null ? s.id : i, label: lab || 'Sale ' + (i + 1), named: !!lab, c: pa.cents, timing: TIMING[s.timing] ? s.timing : 'unknown', listed: !!s.listed };
    });
    if (out.errors.length) { out.state = 'invalid'; return out; }
    var line = pl.cents, hourly = ph.cents, gross = pg.cents;
    var seen = {}, dups = [];
    sales.forEach(function (s) { var k = s.label.toLowerCase() + '|' + s.c; if (s.named && seen[k]) dups.push(s.label); seen[k] = 1; });
    if (dups.length) {   // a possible double entry would double the expected amount: hold every amount and request until it is resolved
      out.state = 'duplicate'; out.duplicates = dups;
      out.warnings.push('\u201c' + dups.join('\u201d, \u201c') + '\u201d is listed twice with the same amount. Remove one if you entered it twice, or give each sale its own label (a date works) if they are different sales.');
      return out;
    }
    var now = sales.filter(function (s) { return s.timing === 'now'; }), later = sales.filter(function (s) { return s.timing === 'later'; }),
        unk = sales.filter(function (s) { return s.timing === 'unknown'; });
    out.nowCents = sum(now); out.laterCents = sum(later); out.unknownCents = sum(unk); out.paidCents = line;
    out.nowLabels = labels(now); out.laterLabels = labels(later); out.unknownLabels = labels(unk);
    var per = inp.period ? ' for ' + inp.period : '';

    if (!inp.separate) {
      out.state = 'unseparated';
      out.requests.push('Could you send an earnings breakdown' + per + ' that shows my hourly pay and my commission as separate lines?');
      out.scope = 'Tally can\u2019t check hourly pay or commission from a single combined total.';
      return out;
    }
    if (line != null && hourly != null && gross != null && hourly + line !== gross) {
      out.state = 'mismatch'; out.mismatch = { hourly: hourly, line: line, gross: gross };
      out.requests.push('Could you send an earnings breakdown' + per + '? The hourly line (' + M(hourly) + ') and commission line (' + M(line) + ') don\u2019t add up to the gross pay (' + M(gross) + ') I see.');
      return out;
    }
    if (line != null && (hourly == null || gross == null)) out.warnings.push('Enter both the hourly line and gross pay to check that the lines add up. That check didn\u2019t run.');
    if (line != null && inp.linePeriod === 'earlier') {
      out.state = 'otherPeriod';
      out.requests.push('Could you tell me which sales the ' + M(line) + ' commission line on this check covers? It looks like it\u2019s for an earlier period.');
      if (sales.length) out.requests.push('Could you also confirm when the commission for ' + list(labels(sales)) + per + ' pays out?');
      return out;
    }
    if (line == null) {
      out.state = 'blank';
      out.requests.push('Could you tell me whether commission' + per + ' was included on this check' + (sales.length ? ', and when the sales I made (' + list(labels(sales)) + ') pay out?' : '?'));
      return finish(out, inp);
    }
    if (!sales.length) { out.state = 'nothing'; return finish(out, inp); }

    if (inp.itemized === 'yes' || inp.itemized === true) return finish(itemized(out, sales, line, !!inp.complete, per), inp);

    // totals only: Tally can see the total, not which sales it paid
    out.basis = 'total';
    var diff = line - out.nowCents;
    if (diff < 0) { out.state = 'ask'; out.askCents = -diff; out.requests.push('Could you send the sales included in this check\u2019s ' + M(line) + ' commission line' + per + '? I expected ' + M(out.nowCents) + ' for ' + list(out.nowLabels) + '.'); }
    else if (unk.length) { out.state = 'timing'; out.extraCents = diff; if (diff > 0) out.requests.push('Could you tell me which sales and pay period this check\u2019s ' + M(line) + ' commission line covers?'); }
    else if (diff === 0) out.state = 'agrees';
    else { out.state = 'extra'; out.extraCents = diff; out.requests.push('Could you tell me which sales and pay period this check\u2019s ' + M(line) + ' commission line covers?'); }
    if (unk.length) out.requests.push('Could you confirm when the commission for ' + list(out.unknownLabels) + ' pays out?');
    return finish(out, inp);
  }

  // payroll's breakdown lists sales: identities and amounts are checked separately from the total.
  // Each sale keeps two independent facts: when the worker expects it (now, later, unknown) and whether the list shows it.
  // Unknown timing is never turned into "expected now", "expected later" or "paid early".
  function itemized(out, sales, line, complete, per) {
    out.basis = 'itemized';
    var listed = sales.filter(function (s) { return s.listed; }), sl = sum(listed);
    out.listedCents = sl; out.listedLabels = labels(listed); out.complete = complete;
    sales.forEach(function (s) {
      s.status = s.listed ? (s.timing === 'now' ? 'paid' : s.timing === 'later' ? 'early' : 'paidUnknown') : (s.timing === 'now' ? (complete ? 'absent' : 'notListed') : s.timing === 'later' ? 'later' : 'open');
      out.sales.push({ label: s.label, cents: s.c, status: s.status, timing: s.timing, listed: s.listed });
    });
    function by(st) { return sales.filter(function (s) { return s.status === st; }); }
    var paid = by('paid'), absent = by('absent'), early = by('early'), paidUnk = by('paidUnknown'), open = by('open');
    out.paidLabels = labels(paid); out.absentLabels = labels(absent); out.earlyLabels = labels(early); out.paidUnknownLabels = labels(paidUnk); out.openLabels = labels(open);
    out.absentCents = sum(absent); out.paidUnknownCents = sum(paidUnk); out.earlyCents = sum(early);
    if (!listed.length && line !== 0) { out.state = 'pickListed'; return out; }
    if (sl !== line) {   // a records conflict comes before any all-clear
      out.state = 'conflict';
      out.requests.push('Could you send the sales behind this check\u2019s ' + M(line) + ' commission line' + per + '? The sales I can see listed add up to ' + M(sl) + '.');
      return out;
    }
    if (!complete) {
      out.state = 'incomplete';
      out.requests.push('Could you send the full list of sales behind this check\u2019s ' + M(line) + ' commission line' + per + '?');
      if (early.length) out.requests.push('Could you also confirm whether the ' + list(labels(early)) + ' commission was paid early?');
      return out;
    }
    function asks(withAbsent) {
      var q = [];
      if (early.length) q.push('whether the ' + list(labels(early)) + ' commission was paid early');
      if (paidUnk.length) q.push('which pay period the ' + list(labels(paidUnk)) + ' commission on this check covers');
      if (withAbsent && absent.length) q.push('when the ' + list(labels(absent)) + ' commission will be included');
      return q.length ? 'Could you confirm ' + (q.length < 3 ? q.join(', and ') : q.slice(0, -1).join(', ') + ', and ' + q[q.length - 1]) + '?' : '';
    }
    if (absent.length && (early.length || paidUnk.length)) {
      out.state = line === out.nowCents ? 'salesDiffer' : 'salesDifferTotal';
      out.requests.push(asks(true));
      return out;
    }
    if (absent.length) {
      out.state = 'ask'; out.askCents = sum(absent); out.named = labels(absent);
      out.requests.push('Could you check the commission for ' + list(out.named) + '? It was due on this check under my plan, and the commission breakdown' + per + ' doesn\u2019t include it.');
      return out;
    }
    if (early.length) {
      out.state = 'early';
      out.requests.push('Could you confirm that the ' + list(out.earlyLabels) + ' commission was paid on this check, and which period it counts for?');
      return out;
    }
    out.state = 'agrees';
    if (open.length) out.requests.push('Could you confirm when the commission for ' + list(labels(open)) + ' pays out?');
    return out;
  }
  // The words a worker sees. Every equality stated here is checked by the caller's numbers; tests/commission_combos.js checks it again.
  function describe(r) {
    var C = M, L = r.paidCents, N = r.nowCents, d = { head: '', why: '', idle: null };
    function j(a) { return list(a); }
    function po(a) { return a.length > 1 ? ' pay out' : ' pays out'; }   // verb agrees with the number of sales named
    var later = r.basis === 'itemized' ? r.sales.filter(function (x) { return x.status === 'later'; }).map(function (x) { return x.label; }) : r.laterLabels || [];
    var laterNote = later.length ? ' Look for ' + j(later) + ' on a later check.' : '';
    switch (r.state) {
      case 'invalid': d.head = 'Check the amounts'; break;
      case 'duplicate': d.head = 'Check for a sale entered twice'; d.why = 'Two entries have the same label and amount, which would double what you expect. Tally holds every amount until that\u2019s sorted out.'; d.idle = 'Sort out the sale entered twice first. Tally won\u2019t draft a request until then.'; break;
      case 'unseparated': d.head = 'Hourly pay and commission aren\u2019t separated'; d.why = 'With only one total, a commission could hide missing hours, or the reverse. Tally won\u2019t check either until the lines are separate.'; break;
      case 'mismatch': d.head = 'The lines don\u2019t add up to gross pay'; d.why = 'Hourly ' + C(r.mismatch.hourly) + ' + commission ' + C(r.mismatch.line) + ' \u2260 gross ' + C(r.mismatch.gross) + '.'; break;
      case 'otherPeriod': d.head = 'This line is for an earlier period'; d.why = 'The stub says this commission is for an earlier period, so it can\u2019t show whether this period\u2019s sales were paid. It never offsets a gap in your hourly pay.'; break;
      case 'blank': d.head = 'No commission line on this stub'; d.why = 'A blank line isn\u2019t the same as $0.00. The commission may have been left off, paid separately or not be due yet.'; break;
      case 'nothing': d.head = 'No sales entered to compare'; d.why = 'Add the sales you expect commission for. Tally has nothing to compare the ' + C(L) + ' line with yet.'; d.idle = 'Add the sales you expect commission for, and Tally will draft a question if one is needed.'; break;
      case 'pickListed': d.head = 'Tick the sales payroll\u2019s list shows'; d.why = 'You said payroll lists sales. Tick each sale that appears on that list, then say whether the list is complete.'; d.idle = 'Tick the sales on payroll\u2019s list, or choose \u201cNo, just a total\u201d, and Tally will draft a question if one is needed.'; break;
      case 'conflict': d.head = 'The listed sales don\u2019t add up to the line'; d.why = 'The sales you ticked as listed add up to ' + C(r.listedCents) + ', but the line shows ' + C(L) + '. Until the records agree, Tally won\u2019t say this line is fine or name a missing sale.'; break;
      case 'incomplete': d.head = 'Ask for the full list of sales'; d.why = 'The listed sales add up to the ' + C(L) + ' line, but payroll hasn\u2019t confirmed the list is every sale on this check, so Tally won\u2019t call any sale missing.'; break;
      case 'salesDiffer': case 'salesDifferTotal': {
        var inc = [];
        if (r.earlyLabels.length) inc.push(j(r.earlyLabels) + ', which you expected on a later check');
        if (r.paidUnknownLabels.length) inc.push(j(r.paidUnknownLabels) + ', whose payout timing you weren\u2019t sure about');
        d.head = r.state === 'salesDiffer' ? 'The total matches. The sales don\u2019t.' : 'The sales on the list aren\u2019t the ones you expected';
        d.why = (r.state === 'salesDiffer' ? 'You expected ' + C(N) + ' on this check and received ' + C(L) + '. ' : 'You expected ' + C(N) + ' on this check; the line is ' + C(L) + '. ') +
          'The complete list includes ' + inc.join(', and ') + ', and leaves out ' + j(r.absentLabels) + ', which you expected on this check. ' +
          (r.earlyLabels.length ? 'An early payout isn\u2019t necessarily a mistake, so ask rather than claim anything is owed.' : 'Ask which sales the line covers rather than claim anything is owed.');
        break; }
      case 'ask':
        d.head = r.named.length ? 'Ask about the ' + r.named.join(', ') + ' commission \u00b7 ' + C(r.askCents) : 'Worth asking about \u00b7 ' + C(r.askCents);
        d.why = 'You expect ' + C(N) + ' on this check and the line shows ' + C(L) + '. ' + (r.named.length ? 'Payroll\u2019s complete list doesn\u2019t include ' + j(r.named) + ', which you expected on this check.' : 'With one total and no list of sales, there\u2019s no basis to say which sale is missing. Ask for the breakdown.');
        break;
      case 'early':
        d.head = 'A sale you expected later is on this check';
        d.why = 'Your ' + C(L) + ' line matches the sales on payroll\u2019s list. The list includes ' + j(r.earlyLabels) + ', which you expected on a later check.' + (r.paidUnknownLabels.length ? ' It also includes ' + j(r.paidUnknownLabels) + ', whose payout timing you weren\u2019t sure about.' : '') + ' That may simply be early. Ask so the same sale isn\u2019t expected again later.';
        break;
      case 'timing':
        d.head = N ? 'Ask when the rest pays out' : r.unknownLabels.length > 1 ? 'Ask when these sales pay out' : 'Ask when this sale pays out';
        d.why = 'You don\u2019t know yet when ' + j(r.unknownLabels) + po(r.unknownLabels) + ', so Tally doesn\u2019t treat ' + (r.unknownLabels.length > 1 ? 'them' : 'it') + ' as missing. ' + (r.extraCents ? 'The line is ' + C(r.extraCents) + ' more than the ' + C(N) + ' you know is due now. Some or all of that could be the commission for ' + j(r.unknownLabels) + ', but without a breakdown it can\u2019t be matched to a sale.' : 'The ' + C(L) + ' line equals the ' + C(N) + ' you know is due now.');
        break;
      case 'extra': d.head = 'The line is more than you expected now'; d.why = 'The line is ' + C(r.extraCents) + ' more than the ' + C(N) + ' you expected now. It may include a sale from an earlier period. It never offsets a gap in your hourly pay.'; break;
      case 'agrees':
        if (r.basis === 'itemized') {
          if (r.paidUnknownLabels.length) {
            d.head = 'The line matches payroll\u2019s list';
            d.why = 'Your ' + C(L) + ' commission line matches the listed sales. You weren\u2019t sure when ' + j(r.paidUnknownLabels) + ' would pay out, but the breakdown shows ' + (r.paidUnknownLabels.length > 1 ? 'they were' : 'it was') + ' included on this check.' + (r.paidLabels.length ? ' The sales you expected on this check (' + j(r.paidLabels) + ') are on the list too.' : '');
          } else {
            d.head = 'The commission line agrees with what\u2019s due now';
            d.why = 'Your ' + C(L) + ' line matches the listed sales, which are the ' + C(N) + ' you expected on this check.';
          }
          if (r.openLabels.length) d.why += ' You don\u2019t know yet when ' + j(r.openLabels) + po(r.openLabels) + '.';
        } else {
          d.head = 'The commission line agrees with what\u2019s due now';
          d.why = 'The ' + C(L) + ' line equals the ' + C(N) + ' you expect on this check' + (r.laterCents ? '; ' + C(r.laterCents) + ' (' + j(r.laterLabels) + ') is due later' : '') + '. Without a list of sales, that shows the total agrees, not which sales it paid.';
        }
        d.idle = 'Nothing to ask about this line.' + laterNote;
        break;
    }
    if (d.idle === null && !r.requests.length) d.idle = 'Nothing to ask about this line.' + laterNote;
    return d;
  }
  function finish(out, inp) {
    if (inp.overtime) {
      out.overtime = true;
      out.requests.push('Could you confirm whether overtime applies to this pay period and, if so, how my commission was included in the overtime rate?');   // the box also covers "I don't know when my workweek starts": never assert overtime
      out.scope = 'Commission can change the overtime rate, including later adjustments, so Tally doesn\u2019t check overtime or the whole paycheck here. This compares the commission line only.';
    }
    return out;
  }
  g.TallyCommission = { check: check, describe: describe, parseMoney: parseMoney, money: M };
})(typeof window !== 'undefined' ? window : this);
