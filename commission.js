/* Tally commission check. A narrow, pure comparison of ONE commission line on an hourly paycheck with the
   payouts the worker expects under their own plan. Integer cents throughout. It never calculates a legal
   commission entitlement, never settles overtime that a commission can change (29 CFR 778.117-778.120),
   never nets commission against hourly pay, and never names a missing sale unless a complete itemized list
   leaves exactly that sale out. Its result contract is separate from the hourly engine (engine.js). */
(function (g) {
  'use strict';
  function cents(v) {
    if (v === '' || v == null) return null;
    var s = String(v).trim().replace(/^\$/, '').replace(/,/g, '');
    if (s === '') return null;
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return NaN;
    var p = s.split('.');
    return +p[0] * 100 + (p[1] ? +(p[1] + '0').slice(0, 2) : 0);
  }
  function M(c) { var n = Math.abs(c); return (c < 0 ? '-' : '') + '$' + Math.floor(n / 100).toLocaleString('en-US') + '.' + ('0' + n % 100).slice(-2); }
  function list(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function sum(a) { return a.reduce(function (n, s) { return n + s.c; }, 0); }

  function check(inp) {
    inp = inp || {};
    var out = { state: '', errors: [], warnings: [], requests: [], named: [], askCents: 0, extraCents: 0,
      scope: 'This compares the commission line only. It does not check your hourly pay or say what you are legally owed.' };
    var line = cents(inp.commissionLine), hourly = cents(inp.hourlyLine), gross = cents(inp.gross);
    if (isNaN(line)) out.errors.push({ field: 'commissionLine', msg: 'Enter the commission line as it appears, like 20.00, or leave it blank if the stub has none.' });
    if (isNaN(hourly)) out.errors.push({ field: 'hourlyLine', msg: 'Enter the hourly pay line as it appears, like 360.00.' });
    if (isNaN(gross)) out.errors.push({ field: 'gross', msg: 'Enter gross pay as it appears, like 380.00.' });
    var sales = (inp.sales || []).map(function (s, i) {
      var c = cents(s.amount);
      return { id: s.id != null ? s.id : i, label: String(s.label || '').trim() || 'Sale ' + (i + 1), c: c, timing: s.timing || 'unknown', listed: !!s.listed };
    });
    sales.forEach(function (s) { if (s.c == null || isNaN(s.c)) out.errors.push({ field: 'sale:' + s.id, msg: 'Enter the commission you expect for \u201c' + s.label + '\u201d, like 10.00.' }); });
    if (out.errors.length) { out.state = 'invalid'; return out; }
    var seen = {}, dups = [];
    sales.forEach(function (s) { var k = s.label.toLowerCase() + '|' + s.c; if (seen[k]) dups.push(s.label); seen[k] = 1; });
    if (dups.length) {   // a possible double entry would double the expected amount: hold every amount and request until the worker resolves it
      out.state = 'duplicate'; out.duplicates = dups;
      out.warnings.push('\u201c' + dups.join('\u201d, \u201c') + '\u201d is listed twice with the same amount. Remove one if you entered it twice, or give each sale its own label (a date works) if they are different sales.');
      return out;
    }

    var now = sales.filter(function (s) { return s.timing === 'now'; }), later = sales.filter(function (s) { return s.timing === 'later'; }),
        unk = sales.filter(function (s) { return s.timing !== 'now' && s.timing !== 'later'; });
    out.nowCents = sum(now); out.laterCents = sum(later); out.unknownCents = sum(unk); out.paidCents = line;
    out.nowLabels = now.map(function (s) { return s.label; }); out.laterLabels = later.map(function (s) { return s.label; }); out.unknownLabels = unk.map(function (s) { return s.label; });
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
    if (line != null && inp.linePeriod === 'earlier') {   // the stub says this line pays an earlier period: it can't be compared with this period's sales
      out.state = 'otherPeriod';
      out.requests.push('Could you tell me which sales the ' + M(line) + ' commission line on this check covers? It looks like it\u2019s for an earlier period.');
      if (sales.length) out.requests.push('Could you also confirm when the commission for ' + list(sales.map(function (s) { return s.label; })) + per + ' pays out?');
      return out;
    }
    if (line == null) {
      out.state = 'blank';
      out.requests.push('Could you tell me whether commission' + per + ' was included on this check' + (sales.length ? ', and when the sales I made (' + list(sales.map(function (s) { return s.label; })) + ') pay out?' : '?'));
    } else {
      var diff = line - out.nowCents;
      if (diff < 0) { out.state = 'ask'; out.askCents = -diff; }
      else if (unk.length) out.state = 'timing';
      else if (diff === 0) out.state = 'agrees';
      else { out.state = 'extra'; out.extraCents = diff; }
      if (out.state === 'timing' && diff > 0) out.extraCents = diff;
    }

    // naming a sale needs a complete itemized list that leaves out exactly the missing amount
    var itemized = inp.itemized === 'yes';
    if (itemized) {
      var listed = sales.filter(function (s) { return s.listed; });
      out.listedLabels = listed.map(function (s) { return s.label; });
      if (line != null && sum(listed) !== line) { out.warnings.push('The sales you marked as listed add up to ' + M(sum(listed)) + ', not the ' + M(line) + ' on the line, so Tally can\u2019t rely on the list.'); itemized = false; }
    }
    if (out.state === 'ask' && itemized && inp.complete) {
      var missing = now.filter(function (s) { return !s.listed; });
      if (missing.length && sum(missing) === out.askCents) out.named = missing.map(function (s) { return s.label; });
    }

    if (out.state === 'ask') {
      if (out.named.length) out.requests.push('Could you check the commission for ' + list(out.named) + '? It was due on this check under my plan, and the commission breakdown' + per + ' doesn\u2019t include it.');
      else out.requests.push('Could you send the sales included in this check\u2019s ' + M(line) + ' commission line' + per + '? I expected ' + M(out.nowCents) + ' for ' + list(out.nowLabels) + '.');
    }
    if (out.state === 'extra' || (out.state === 'timing' && out.extraCents > 0)) out.requests.push('Could you tell me which sales and pay period this check\u2019s ' + M(line) + ' commission line covers?');
    if (unk.length && out.state !== 'blank') out.requests.push('Could you confirm when the commission for ' + list(out.unknownLabels) + ' pays out?');
    if (inp.overtime) {
      out.overtime = true;
      out.requests.push('This period included overtime. Could you confirm how commission was included in the overtime rate?');
      out.scope = 'Commission can change the overtime rate, including later adjustments, so Tally doesn\u2019t check overtime or the whole paycheck here. This compares the commission line only.';
    }
    return out;
  }
  g.TallyCommission = { check: check, cents: cents, money: M };
})(typeof window !== 'undefined' ? window : this);
