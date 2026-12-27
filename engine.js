/* Tally engine (internal name ShiftProof) — worker-side paycheck investigation.
   Pure JS, no DOM. Runs in the browser and in JavaScriptCore (tests).
   Money in integer cents, time in integer minutes.
   Never proves a cause: it lists explanations consistent with the numbers,
   picks the check that best separates them, and keeps "something we don't model" open. */
(function (root) {
  'use strict';
  var TOL_HOURS = 0.011;          // stub hours are printed to 0.01 h
  var TOL_CENTS = 3;              // per-line rounding differences

  // ---------- dates & time ----------
  function dayNum(iso) { var p = iso.split('-'); return Math.floor(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000); }
  function dow(iso) { return (dayNum(iso) + 4) % 7; }            // 0 = Sunday (1970-01-01 was Thursday)
  function weekKey(iso, start) { var d = dayNum(iso); return d - ((dow(iso) - start + 7) % 7); }
  function toMin(hhmm) { var p = String(hhmm).split(':'); return (+p[0]) * 60 + (+p[1]); }
  function fmtTime(m) { m = ((m % 1440) + 1440) % 1440; var h = Math.floor(m / 60), mm = m % 60, ap = h < 12 ? 'AM' : 'PM'; var h12 = h % 12 === 0 ? 12 : h % 12; return h12 + ':' + (mm < 10 ? '0' : '') + mm + ' ' + ap; }
  var DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function dayLabel(iso) { var p = iso.split('-'); return DAYS[dow(iso)] + ' ' + (+p[1]) + '/' + (+p[2]); }
  function hrs(min) { return (Math.round(min / 60 * 100) / 100).toFixed(2); }
  function money(c) { var s = c < 0 ? '-' : ''; c = Math.abs(Math.round(c)); return s + '$' + String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + ('0' + (c % 100)).slice(-2); }

  // ---------- normalise input ----------
  function normalize(input) {
    var shifts = (input.shifts || []).map(function (s, i) {
      var a = toMin(s.in), b = toMin(s.out); if (b <= a) b += 1440;   // overnight
      return { i: i, id: s.id != null && s.id !== '' ? String(s.id) : null, date: s.date, inMin: a, outMin: b, span: b - a, breakMin: +(s.breakMin || 0), unsure: !!s.unsure, source: s.source || input.recordSource || 'memory' };
    }).sort(function (x, y) { return dayNum(x.date) - dayNum(y.date) || x.inMin - y.inMin; });
    var period = input.period && input.period.start && input.period.end ? input.period : null, outside = [];
    if (period) { shifts = shifts.filter(function (s) { var d = dayNum(s.date), ok = d >= dayNum(period.start) && d <= dayNum(period.end); if (!ok) outside.push(s); return ok; }); }
    var split = [];
    shifts.forEach(function (s, k) { s.k = k; s.label = dayLabel(s.date); });
    var srcs = {}; shifts.forEach(function (s) { srcs[s.source] = 1; });
    outside.forEach(function (s) { s.label = dayLabel(s.date); });
    var maxRate = Math.max(Math.round(+input.rate * 100), input.rateChange && input.rateChange.newRate ? Math.round(+input.rateChange.newRate * 100) : 0);
    return { outsidePeriod: outside, splitShifts: split,
      // stubs print hours to 0.01 h, so gross can differ from whole-minute pay by about half a hundredth of an hour
      tol: Math.max(TOL_CENTS, Math.ceil(maxRate * 0.005) + 1),
      rate: Math.round(+input.rate * 100),
      rateChange: input.rateChange && input.rateChange.date ? { date: input.rateChange.date, cents: Math.round(+input.rateChange.newRate * 100) } : null,
      otAfter: (input.otThresholdHours || 40) * 60, otMult: input.otMultiplier || 1.5,
      weekStart: +(input.workweekStart || 0),
      period: input.period || null,
      source: Object.keys(srcs).length > 1 ? 'mixed' : (Object.keys(srcs)[0] || input.recordSource || 'memory'),
      shifts: shifts,
      stub: { reg: Math.round(+input.stub.regHours * 60 * 100) / 100, ot: Math.round(+(input.stub.otHours || 0) * 60 * 100) / 100, gross: Math.round(+input.stub.gross * 100), net: input.stub.net != null && input.stub.net !== '' ? Math.round(+input.stub.net * 100) : null }
    };
  }
  function rateOn(ctx, iso, old) { if (ctx.rateChange && !old && dayNum(iso) >= dayNum(ctx.rateChange.date)) return ctx.rateChange.cents; return ctx.rate; }

  // ---------- pay calculation from per-shift paid minutes ----------
  // paid: array (by k) of paid minutes; rates: array (by k) of rate cents; mode 'week' | 'period'
  function payFrom(ctx, paid, rates, mode) {
    // An overnight shift that runs past midnight into the first day of the next workweek counts its after-midnight
    // time in that next workweek (29 CFR 778.104: each workweek stands alone). Paid minutes are split by clock time,
    // with any unpaid break assumed to fall before midnight.
    var groups = {}; ctx.shifts.forEach(function (s) {
      var g = mode === 'period' ? 'P' : weekKey(s.date, ctx.weekStart), post = 0;
      if (mode !== 'period' && s.inMin + s.span > 1440 && (dow(s.date) + 1) % 7 === ctx.weekStart) post = Math.max(0, Math.min(paid[s.k], s.inMin + s.span - 1440));
      if (paid[s.k] - post > 0 || !post) (groups[g] = groups[g] || []).push({ k: s.k, m: paid[s.k] - post });
      if (post) (groups[g + 7] = groups[g + 7] || []).push({ k: s.k, m: post });
    });
    var reg = 0, ot = 0, cents = 0;
    Object.keys(groups).forEach(function (g) {
      var acc = 0;
      groups[g].forEach(function (e) {
        var limit = mode === 'period' ? ctx.otAfter * 2 : ctx.otAfter;   // 'period' = hours averaged over two weeks (not allowed)
        var k = e.k, m = e.m, r = rates[k], regPart = Math.max(0, Math.min(m, limit - acc)), otPart = m - regPart;
        acc += m; reg += regPart; ot += otPart; cents += regPart * r / 60 + otPart * r * ctx.otMult / 60;
      });
    });
    return { reg: reg, ot: ot, gross: Math.round(cents) };
  }
  function fits(ctx, p) {
    return Math.abs(p.reg / 60 - ctx.stub.reg / 60) <= TOL_HOURS && Math.abs(p.ot / 60 - ctx.stub.ot / 60) <= TOL_HOURS && Math.abs(p.gross - ctx.stub.gross) <= ctx.tol;
  }
  function recorded(ctx) { return ctx.shifts.map(function (s) { return s.span - s.breakMin; }); }
  function baseRates(ctx, old) { return ctx.shifts.map(function (s) { return rateOn(ctx, s.date, old); }); }

  // ---------- explanation library ----------
  // Each transform takes (ctx, state) and returns a new state {paid[], rates[], mode, deducted[], tags[]} or null if it changes nothing.
  function clone(st) { return { paid: st.paid.slice(), rates: st.rates.slice(), mode: st.mode, deducted: st.deducted.slice(), roundedShifts: st.roundedShifts, parts: st.parts.slice() }; }
  function ceilTo(m, s) { return Math.ceil(m / s) * s; } function floorTo(m, s) { return Math.floor(m / s) * s; } function nearTo(m, s) { return Math.round(m / s) * s; }
  var FIXED = [];
  [5, 6].forEach(function (T) {
    FIXED.push({ id: 'autoBreak' + T, kind: 'autoBreak', apply: function (ctx, st) {
      var n = clone(st), changed = false;
      ctx.shifts.forEach(function (s) { if (s.span >= T * 60 && s.breakMin < 30) { n.paid[s.k] -= (30 - s.breakMin); n.deducted[s.k] = 30 - s.breakMin; changed = true; } });
      if (!changed) return null; n.parts.push({ kind: 'autoBreak', T: T }); return n; } });
  });
  [[6, 'against'], [15, 'against'], [15, 'nearest']].forEach(function (cfg) {
    FIXED.push({ id: 'round' + cfg[1] + cfg[0], kind: 'round', apply: function (ctx, st) {
      var n = clone(st), changed = false;
      ctx.shifts.forEach(function (s) {
        var a = cfg[1] === 'against' ? ceilTo(s.inMin, cfg[0]) : nearTo(s.inMin, cfg[0]);
        var b = cfg[1] === 'against' ? floorTo(s.outMin, cfg[0]) : nearTo(s.outMin, cfg[0]);
        var delta = (b - a) - s.span; if (delta !== 0) { n.paid[s.k] += delta; changed = true; }
      });
      if (!changed) return null; n.parts.push({ kind: 'round', step: cfg[0], dir: cfg[1] }); return n; } });
  });
  FIXED.push({ id: 'oldRate', kind: 'oldRate', apply: function (ctx, st) {
    if (!ctx.rateChange) return null; var n = clone(st), changed = false;
    ctx.shifts.forEach(function (s) { if (n.rates[s.k] === ctx.rateChange.cents && dayNum(s.date) >= dayNum(ctx.rateChange.date)) { n.rates[s.k] = ctx.rate; changed = true; } });
    if (!changed) return null; n.parts.push({ kind: 'oldRate' }); return n; } });
  function lateRaiseTransforms(ctx) {
    if (!ctx.rateChange) return [];
    var post = ctx.shifts.filter(function (s) { return dayNum(s.date) >= dayNum(ctx.rateChange.date); }), out = [];
    for (var j = 1; j < post.length; j++) (function (j) { out.push({ id: 'lateRaise' + j, kind: 'oldRate', apply: function (ctx2, st) {
      var n = clone(st); post.slice(0, j).forEach(function (s) { n.rates[s.k] = ctx.rate; }); n.parts.push({ kind: 'oldRate', upto: post[j - 1].k }); return n; } }); })(j);
    return out;
  }
  FIXED.push({ id: 'otPeriod', kind: 'otPeriod', apply: function (ctx, st) {
    var n = clone(st); n.mode = 'period'; var a = payFrom(ctx, st.paid, st.rates, 'week'), b = payFrom(ctx, st.paid, st.rates, 'period');
    if (a.ot === b.ot) return null; n.parts.push({ kind: 'otPeriod' }); return n; } });
  function tailTransforms(ctx) {
    if (!ctx.period) return [];
    return ctx.shifts.filter(function (s) { return s.date === ctx.period.end && s.outMin > 1440; }).map(function (s) { return { id: 'tail' + s.k, kind: 'tail', apply: function (ctx2, st) {
      var keep = Math.max(0, 1440 - s.inMin - s.breakMin), d = keep - st.paid[s.k]; if (d >= 0) return null; var n = clone(st); n.paid[s.k] = keep; n.parts.push({ kind: 'tail', k: s.k, delta: d }); return n; } }; });
  }
  function missingTransforms(ctx) {
    return ctx.shifts.map(function (s) { return { id: 'missing' + s.k, kind: 'missing', apply: function (ctx2, st) { if (st.paid[s.k] === 0) return null; var n = clone(st); n.paid[s.k] = 0; n.parts.push({ kind: 'missing', k: s.k }); return n; } }; });
  }
  // Solved transforms: amount is solved so totals match the stub.
  function solvedPunch(ctx, st, k, who) {
    var p = payFrom(ctx, st.paid, st.rates, st.mode), need = Math.round(ctx.stub.reg + ctx.stub.ot - (p.reg + p.ot));
    if (need === 0) return null; var nm = st.paid[k] + need; if (nm < 0 || Math.abs(need) > 360) return null;
    var n = clone(st); n.paid[k] = nm; n.parts.push({ kind: who, k: k, delta: need }); return n;
  }
  function solvedRate(ctx, st) {
    var p = payFrom(ctx, st.paid, st.rates, st.mode);
    if (Math.abs(p.reg - ctx.stub.reg) > 0.6 || Math.abs(p.ot - ctx.stub.ot) > 0.6) return null;
    var units = (p.reg + p.ot * ctx.otMult) / 60; if (units <= 0) return null;
    var r = Math.round(ctx.stub.gross / units); if (st.rates.every(function (x) { return Math.abs(x - r) < 1; })) return null;
    if (ctx.rateChange && Math.abs(r - ctx.rate) < 1) return null;   // same as 'old rate after the raise'
    var n = clone(st); n.rates = n.rates.map(function () { return r; }); n.parts.push({ kind: 'rateDiff', cents: r }); return n;
  }

  // ---------- enumerate explanations ----------
  // Simplest first: single causes. Two-cause combinations are kept separately and only used
  // when the evidence rules out every single cause (or when no single cause fits at all).
  function enumerate(ctx) {
    var start = { paid: recorded(ctx), rates: baseRates(ctx), mode: 'week', deducted: ctx.shifts.map(function () { return 0; }), parts: [] };
    var fixed = FIXED.concat(missingTransforms(ctx), lateRaiseTransforms(ctx), tailTransforms(ctx)), singles = [], pairs = [], seen = {};
    function add(st, list) {
      var p = payFrom(ctx, st.paid, st.rates, st.mode); if (!fits(ctx, p)) return;
      var key = st.parts.map(function (x) { return JSON.stringify(x); }).sort().join('|'); if (seen[key]) return; seen[key] = 1;
      list.push(describe(ctx, st, p));
    }
    var p0 = payFrom(ctx, start.paid, start.rates, 'week'), baseline = describe(ctx, start, p0).predictions;
    if (fits(ctx, p0)) { add(start, singles); return { singles: singles, pairs: [], matched: true, baseline: baseline }; }
    var applied = [];
    fixed.forEach(function (t) { var s = t.apply(ctx, start); if (s) { applied.push(s); add(s, singles); } });
    ctx.shifts.forEach(function (s) { ['clockDiff', 'recordDiff'].forEach(function (w) { var x = solvedPunch(ctx, start, s.k, w); if (x) add(x, singles); }); });
    var r1 = solvedRate(ctx, start); if (r1) add(r1, singles);
    var gapMin = Math.round(ctx.stub.reg + ctx.stub.ot - (p0.reg + p0.ot));
    if (gapMin >= 120) { var u = clone(start); u.extraMin = gapMin; u.parts.push({ kind: 'unlogged', delta: gapMin }); describeExtra(u); singles.push(u.described); }
    function describeExtra(u) { var d = describe(ctx, u, { reg: ctx.stub.reg, ot: ctx.stub.ot, gross: ctx.stub.gross }); d.owedCents = 0; d.predictions.extraDay = 'yes'; d.predictions.dailyPaid = '*'; u.described = d; }
    applied.forEach(function (s1) {
      fixed.forEach(function (t) { var s2 = t.apply(ctx, s1); if (s2 && s2.parts.length === 2 && !(s2.parts[0].kind === 'missing' && s2.parts[1].kind === 'missing')) add(s2, pairs); });
      if (s1.parts[0].kind !== 'missing') ctx.shifts.forEach(function (s) { ['clockDiff', 'recordDiff'].forEach(function (w) { var x = solvedPunch(ctx, s1, s.k, w); if (x && Math.abs(x.parts[1].delta) <= 180) add(x, pairs); }); });
      var r2 = solvedRate(ctx, s1); if (r2) add(r2, pairs);
    });
    return { singles: singles, pairs: pairs, matched: false, baseline: baseline };
  }

  // ---------- describe an explanation: label, owed, predictions for each check ----------
  function describe(ctx, st, p) {
    var rec = recorded(ctx), recPay = payFrom(ctx, rec, baseRates(ctx), 'week');
    var parts = st.parts, kinds = parts.map(function (x) { return x.kind; });
    var recordWrong = kinds.indexOf('recordDiff') >= 0 || kinds.indexOf('tail') >= 0;
    // What the worker is owed if this explanation is the true one.
    var owed;
    if (recordWrong) {
      // the worker's record is wrong for that shift; the correct pay uses the corrected record, with any other cause undone
      var corrected = rec.slice(); parts.forEach(function (x) { if (x.kind === 'recordDiff' || x.kind === 'tail') corrected[x.k] += x.delta; });
      var fair = payFrom(ctx, corrected, baseRates(ctx), 'week'); owed = fair.gross - ctx.stub.gross;
    } else owed = recPay.gross - ctx.stub.gross;
    var roundNeutral = parts.length === 1 && parts[0].kind === 'round' && parts[0].dir === 'nearest';
    if (roundNeutral) owed = 0;  // neutral rounding is treated as "ask, not owed" (29 CFR 785.48 allows rounding that averages out)
    var labels = parts.map(function (x) {
      var s = x.k != null ? ctx.shifts[x.k] : null;
      switch (x.kind) {
        case 'autoBreak': return 'A 30-min break was automatically deducted on shifts of ' + x.T + '+ hours where you recorded no break';
        case 'round': return x.dir === 'against' ? 'Clock times were rounded to ' + x.step + ' min in the employer\u2019s favor (in rounded up, out rounded down)' : 'Clock times were rounded to the nearest ' + x.step + ' min';
        case 'oldRate': if (x.upto != null) return 'Your raise was applied late: hours through ' + ctx.shifts[x.upto].label + ' were paid at the old rate (' + money(ctx.rate) + ' instead of ' + money(ctx.rateChange.cents) + ')';
          return 'Hours on or after ' + ctx.rateChange.date + ' were paid at the old rate (' + money(ctx.rate) + ' instead of ' + money(ctx.rateChange.cents) + ')';
        case 'otPeriod': if (ctx.period && dayNum(ctx.period.end) - dayNum(ctx.period.start) < 7) return 'Hours over 40 in the workweek were paid at your regular rate instead of 1.5\u00d7 (no overtime was paid). For covered non-exempt workers, federal law requires 1.5\u00d7 for hours over 40 in a workweek (29 U.S.C. 207(a); 29 CFR 778.104)';
          return 'Overtime was figured by averaging your two weeks together (80 h) instead of each workweek over 40 h. Federal rules treat each workweek separately and do not allow averaging (29 CFR 778.104)';
        case 'missing': return 'Your ' + s.label + ' shift is not on this paycheck';
        case 'clockDiff': return 'Payroll counted ' + hrs(Math.abs(x.delta)) + ' h ' + (x.delta < 0 ? 'less' : 'more') + ' than you for ' + s.label + ' (a missed punch or an edit), and your note is right';
        case 'tail': return 'Your ' + s.label + ' shift ran past midnight, and payroll counted the ' + hrs(Math.abs(x.delta)) + ' h after midnight in the next pay period. Those hours should be on your next paycheck; check it';
        case 'recordDiff': return 'Your note for ' + s.label + ' may be off: payroll\u2019s ' + hrs(Math.abs(x.delta)) + ' h ' + (x.delta < 0 ? 'shorter' : 'longer') + ' time could be the correct one';
        case 'rateDiff': return 'You were paid ' + money(x.cents) + '/h instead of your expected rate';
        case 'unlogged': return 'Payroll paid you for ' + hrs(x.delta) + ' h more than your notes. You may have left a shift out of your notes (not an underpayment)';
      }
    });
    var paidPerShift = st.paid.slice();
    var deductedDays = []; st.deducted.forEach(function (d, k) { if (d > 0) deductedDays.push(k); });
    var predictions = {};
    predictions['dailyPaid'] = paidPerShift.map(hrs).join(',');
    predictions['breakLine'] = deductedDays.length ? 'yes' : 'no';
    // what the timecard's per-day meal/break deduction column would show (minutes); '*' = could be either
    var touched = {}; parts.forEach(function (x) { if (x.k != null) touched[x.k] = 1; });
    predictions['deductions'] = ctx.shifts.map(function (s) { if (st.deducted[s.k] > 0) return '30'; if (s.breakMin > 0 || touched[s.k]) return '*'; return '0'; }).join(',');
    predictions['extraDay'] = 'no';
    var rs = {}; st.rates.forEach(function (r, k) { if (paidPerShift[k] > 0) rs[r] = 1; });
    predictions['rateLines'] = Object.keys(rs).map(Number).sort(function (a, b) { return a - b; }).map(money).join(' + ');
    ctx.shifts.forEach(function (s) {
      var rd = parts.some(function (x) { return x.kind === 'recordDiff' && x.k === s.k; }), cd = parts.some(function (x) { return x.kind === 'clockDiff' && x.k === s.k; });
      predictions['myEvidence:' + s.k] = rd ? 'contradicts' : (cd ? 'confirms' : '*');
    });
    var id = parts.map(function (x) { return x.kind + (x.k != null ? x.k : '') + (x.T || '') + (x.step || '') + (x.dir || ''); }).join('+');
    var computational = parts.length === 1 && parts[0].kind === 'otPeriod';   // hours are right; only the stub's arithmetic differs
    return { id: id || 'asRecorded', computational: computational, parts: parts, label: labels.length ? labels.join(' AND ') : 'Paid exactly as your record shows', owedCents: owed, neutralRounding: roundNeutral, causes: parts.length,
             conditional: kinds.indexOf('autoBreak') >= 0 ? 'if you really did not take those breaks' : null, predictions: predictions, paidPerShift: paidPerShift, pay: p };
  }

  // ---------- checks the worker can do ----------
  function checkQuestion(ctx, key) {
    var t = key.split(':'), s = t[1] != null ? ctx.shifts[+t[1]] : null;
    switch (t[0]) {
      case 'dailyPaid': return { q: 'Open your timecard or pay portal. For each day, how many hours were you paid, and is a meal or break deduction shown?', where: 'Timecard / pay portal (daily hours)', cost: 2, input: 'perDay', alsoKeys: ['deductions'] };
      case 'deductions': return { q: 'Does your timecard show a meal or break deduction on any of these days? How many minutes on each day?', where: 'Timecard', cost: 1, input: 'perDayDeduction' };
      case 'breakLine': return { q: 'If the timecard doesn\u2019t list deductions day by day: does it show any meal or break deduction on a day you did not take a break?', where: 'Timecard', cost: 1, input: 'yesno' };
      case 'took': return { q: s.label + ' is ' + (t[2] || '30') + ' min short on the timecard. Did you take a break that day, or work through it?', where: 'Your memory of the day', cost: 1, input: 'took', k: +t[1] };
      case 'extraDay': return { q: 'Does your timecard show a day you worked that is not in your list?', where: 'Timecard', cost: 1, input: 'yesno' };
      case 'rateLines': return { q: 'What hourly rate(s) are printed on the pay stub lines?', where: 'Pay stub', cost: 1, input: 'rate' };
      case 'myEvidence': return { q: 'Do you have anything from ' + s.label + ' that shows when you actually started or stopped? For example a punch photo, a text sent at clock-out, or a receipt. A schedule does not count: it shows planned times, not worked times.', where: 'Your phone', cost: 2, input: 'proof', k: +t[1] };
      case 'correctedTimes': return { q: 'Your proof shows different times for ' + s.label + '. What in and out times does it show?', where: 'Your proof', cost: 1, input: 'times', k: +t[1] };
    }
  }
  function partition(live, key) {
    var groups = {}, wild = [];
    live.forEach(function (h) { var v = h.predictions[key]; if (v === '*' || v == null) wild.push(h.id); else (groups[v] = groups[v] || []).push(h.id); });
    var vals = Object.keys(groups); vals.forEach(function (v) { groups[v] = groups[v].concat(wild); });
    return { groups: groups, wild: wild, values: vals };
  }
  function packCheck(ctx, key, extra) {
    var q = checkQuestion(ctx, key), o = { key: extKey(ctx, key), internalKey: key, question: q.q, where: q.where, cost: q.cost, input: q.input, k: q.k, alsoKeys: q.alsoKeys || [] };
    if (q.k != null) { o.shiftId = ctx.shifts[q.k].id; o.day = ctx.shifts[q.k].label; }
    for (var x in extra) o[x] = extra[x]; return o;
  }
  // Minimax: the check whose worst-case answer leaves the fewest explanations; ties -> fewer expected, then cheaper.
  function minimaxCheck(ctx, live, done) {
    if (live.length < 2) return null;
    var keys = {}, best = null; live.forEach(function (h) { Object.keys(h.predictions).forEach(function (k) { keys[k] = 1; }); });
    Object.keys(keys).forEach(function (key) {
      if (done[key]) return; if ((key === 'breakLine' && !done.deductions) || (key === 'deductions' && !done.dailyPaid)) return; var part = partition(live, key);
      if (part.values.length < 2) return;
      var sizes = part.values.map(function (v) { return part.groups[v].length; }), worst = Math.max.apply(null, sizes);
      if (worst >= live.length) return;
      var expct = sizes.reduce(function (a, b) { return a + b * b; }, 0) / live.length, c = checkQuestion(ctx, key).cost;
      var score = [worst, expct, c];
      if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && (score[1] < best.score[1] - 1e-9 || (Math.abs(score[1] - best.score[1]) < 1e-9 && score[2] < best.score[2])))) best = { key: key, score: score, part: part };
    });
    if (!best) return null;
    var byId = {}; live.forEach(function (h) { byId[h.id] = h; });
    return packCheck(ctx, best.key, { worstCaseRemaining: best.score[0],
      outcomes: best.part.values.map(function (v) { return { answer: v, keeps: best.part.groups[v].map(function (id) { return byId[id].label; }) }; }) });
  }
  function answerMatches(pred, ans) {
    if (pred === '*' || pred == null) return true;
    var a = String(ans).trim().toLowerCase(), p = String(pred).trim().toLowerCase();
    if (p.indexOf(',') >= 0 || a.indexOf(',') >= 0) { var pa = p.split(','), aa = a.split(','); if (pa.length !== aa.length) return false; return pa.every(function (x, i) { var y = aa[i].trim(); return y === '?' || y === '' || x.trim() === '*' || Math.abs(parseFloat(x) - parseFloat(y)) <= 0.011; }); }
    if (!isNaN(parseFloat(a)) && !isNaN(parseFloat(p)) && p.indexOf('$') < 0) return Math.abs(parseFloat(a) - parseFloat(p)) <= 0.011;
    return a.replace(/\s/g, '') === p.replace(/\s/g, '');
  }
  function known(ans) { return ans != null && ans !== 'unavailable' && ans !== 'none'; }

  // ---------- evidence strength ----------
  // documented: clock/punch records, independent proof that matches, or times corrected from proof.
  // recalled (memory) and planned (schedule) times can show a calculated difference but never support an underpayment.
  function applyCorrections(ctx, evidence) {
    var eff = {}; Object.keys(evidence).forEach(function (k) { eff[k] = evidence[k]; });
    Object.keys(evidence).forEach(function (key) {
      var m = /^correctedTimes:(\d+)$/.exec(key); if (!m || !known(evidence[key])) return;
      var t = /(\d{1,2}:\d{2})\s*[-\u2013to ]+\s*(\d{1,2}:\d{2})/.exec(String(evidence[key])); var s = ctx.shifts[+m[1]]; if (!t || !s) return;
      var a = toMin(t[1]), b = toMin(t[2]); if (b <= a) b += 1440;
      s.inMin = a; s.outMin = b; s.span = b - a; s.corrected = true; eff['myEvidence:' + m[1]] = 'confirms';
    });
    return eff;
  }
  function allClock(ctx) { return ctx.shifts.every(function (s) { return s.source === 'clock'; }); }
  function documented(ctx, ev, k) { return ctx.shifts[k].source === 'clock' || ev['myEvidence:' + k] === 'confirms' || !!ctx.shifts[k].corrected; }
  function dailyKnown(ev) { return known(ev.dailyPaid) && String(ev.dailyPaid).indexOf('?') < 0; }

  // ---------- "several days are off": generic explanations, made concrete once daily hours are known ----------
  function multiDay(ctx, ev, p0) {
    var rec = recorded(ctx), gap = Math.round(ctx.stub.reg + ctx.stub.ot - (p0.reg + p0.ot));
    if (gap > -1 || ctx.shifts.length < 2) return [];
    var days = null, unknown = ctx.shifts.length, knownSum = 0;
    if (known(ev.dailyPaid)) {
      var vals = String(ev.dailyPaid).split(','); if (vals.length !== ctx.shifts.length) return [];
      days = []; unknown = 0;
      vals.forEach(function (v, k) { v = v.trim(); if (v === '?' || v === '') { unknown++; return; } var d = Math.round(parseFloat(v) * 60) - rec[k]; knownSum += d; if (Math.abs(d) >= 1) days.push({ k: k, d: d }); });
      var possible = days.length >= 2 || (unknown > 0 && days.length + unknown >= 2 && Math.abs(knownSum - gap) >= 1);
      if (!possible) return [];
      if (unknown === 0 && Math.abs(knownSum - gap) >= 2) return [];
      if (days.some(function (x) { return x.d > 0; })) return [];
    }
    var named = days && days.length ? days.map(function (x) { return ctx.shifts[x.k].label; }).join(', ') + (unknown ? ' and possibly other days' : '') : 'two or more days';
    var recPay = payFrom(ctx, rec, baseRates(ctx), 'week'), out = [];
    [['multiPayroll', 'Payroll paid you less than your record on ' + named + ' (missed punches, edits or deductions)', recPay.gross - ctx.stub.gross, 'confirms'],
     ['multiRecord', 'Your record overstates your time on ' + named + ' (you left early or came late, or these are scheduled times, not worked times)', 0, 'contradicts']].forEach(function (g) {
      var pred = { dailyPaid: '*', breakLine: 'no', extraDay: 'no', deductions: '*' };
      ctx.shifts.forEach(function (s) { pred['myEvidence:' + s.k] = days && days.some(function (x) { return x.k === s.k; }) ? g[3] : '*'; });
      out.push({ id: g[0], parts: [{ kind: g[0], days: days ? days.map(function (x) { return x.k; }) : null, complete: !!days && unknown === 0 }], label: g[1], owedCents: g[2], causes: 2, generic: true,
                 conditional: null, predictions: pred, paidPerShift: rec.map(function (m, k) { var x = days && days.filter(function (y) { return y.k === k; })[0]; return x ? m + x.d : m; }) });
    });
    return out;
  }

  // ---------- what each explanation needs before it can SUPPORT a conclusion ----------
  var ZERO_KINDS = { recordDiff: 1, multiRecord: 1, unlogged: 1, tail: 1 };
  function partNeeds(ctx, ev, x) {
    function firstUnasked(days) { if (!days.length) return null; for (var j = 0; j < days.length; j++) if (ev['myEvidence:' + days[j]] == null) return 'myEvidence:' + days[j]; return 'myEvidence:' + days[0]; }
    // returns null if established, otherwise the evidence key still needed
    var needDaily = dailyKnown(ev) ? null : (known(ev.dailyPaid) || ev.dailyPaid == null ? 'dailyPaid' : 'unavailable');
    switch (x.kind) {
      case 'autoBreak': {   // a global "yes" cannot establish deductions on specific days: need each day's deduction and whether the break was taken
        var dl = listMinutes(ev.deductions, ctx.shifts.length, 1), ds = ctx.shifts.filter(function (s) { return s.span >= x.T * 60 && s.breakMin < 30; });
        for (var j = 0; j < ds.length; j++) { if (!dl || dl[ds[j].k] == null) return 'deductions'; if (ev['took:' + ds[j].k] !== 'worked') return 'took:' + ds[j].k; }
        return null; }
      case 'round': if (needDaily) return needDaily; return allClock(ctx) ? null : 'unavailable';
      case 'oldRate': case 'rateDiff': return known(ev.rateLines) ? null : 'rateLines';
      case 'otPeriod': return needDaily;
      case 'missing': case 'clockDiff': if (needDaily) return needDaily; return documented(ctx, ev, x.k) ? null : 'myEvidence:' + x.k;
      case 'multiPayroll': if (needDaily) return needDaily; return firstUnasked(x.days.filter(function (d) { return !documented(ctx, ev, d); }));
      case 'unlogged': return ev.extraDay === 'yes' ? null : 'extraDay';
      case 'tail': return needDaily;
      case 'recordDiff': return 'myEvidence:' + x.k;                       // only corrected times can settle it
      case 'multiRecord': return x.days && x.days.length ? firstUnasked(x.days) : (needDaily || 'unavailable');
    }
    return null;
  }
  function needs(ctx, ev, h, positiveOnly) {
    var out = []; h.parts.forEach(function (x) { if (positiveOnly && ZERO_KINDS[x.kind]) return; if (x.kind === 'round' && x.dir === 'nearest' && positiveOnly) return; var n = partNeeds(ctx, ev, x); if (n) out.push(n); });
    return out;
  }
  var WHY = { breakLine: 'the timecard has to show the break deduction', dailyPaid: 'the daily hours on your timecard are needed', rateLines: 'the rate printed on the stub is needed',
              extraDay: 'the timecard has to show the extra day', unavailable: 'the evidence it needs is not available' };
  function whyText(ctx, key, ev) { if (/^myEvidence/.test(key) && ev && ev[key] === 'contradicts') return 'your proof shows different times for ' + ctx.shifts[+key.split(':')[1]].label + ', and the corrected times have not been entered';
    if (/^myEvidence/.test(key) && ctx.shifts[+key.split(':')[1]].source === 'clock') return 'payroll and your clock records disagree for ' + ctx.shifts[+key.split(':')[1]].label + ', and only proof of the actual times can settle it';
    if (/^myEvidence/.test(key)) return 'your times for ' + ctx.shifts[+key.split(':')[1]].label + ' are ' + (ctx.shifts[+key.split(':')[1]].source === 'schedule' ? 'scheduled' : 'remembered') + ', not documented'; return WHY[key] || 'more evidence is needed'; }

  // ---------- v3: evidence keyed to stable shift ids ----------
  var PER_DAY = /^(myEvidence|correctedTimes|took|ded|paid|proof):(.+)$/;
  function extKey(ctx, key) { var m = PER_DAY.exec(key); if (!m) return key; var s = ctx.shifts[+m[2]]; return s && s.id != null ? m[1] + ':' + s.id : key; }
  function listMinutes(v, n, scale) {
    if (!known(v)) return null; var a = String(v).split(','); if (a.length !== n) return null;
    return a.map(function (x) { x = x.trim(); if (x === '?' || x === '' || x === '*' || !isFinite(parseFloat(x))) return null; return Math.round(parseFloat(x) * scale); });
  }
  // Evidence may name a shift by id ("took:wed") or, when no ids are given, by position ("took:2").
  // Evidence that names a shift no longer in the list is dropped and reported, never re-attached to another day.
  function resolveEvidence(ctx, evidence) {
    var byId = {}, outIds = {}, hasIds = ctx.shifts.concat(ctx.outsidePeriod).some(function (s) { return s.id != null; }), out = {}, ignored = [];
    ctx.shifts.forEach(function (s) { if (s.id != null) byId[s.id] = s.k; }); ctx.outsidePeriod.forEach(function (s) { if (s.id != null) outIds[s.id] = 1; });
    Object.keys(evidence).forEach(function (key) {
      var m = PER_DAY.exec(key); if (!m) { out[key] = evidence[key]; return; }
      var k = Object.prototype.hasOwnProperty.call(byId, m[2]) ? byId[m[2]] : (!hasIds && /^\d+$/.test(m[2]) && +m[2] < ctx.shifts.length ? +m[2] : null);
      if (k == null) { if (!outIds[m[2]]) ignored.push(key); return; }
      out[m[1] + ':' + k] = evidence[key];
    });
    function mergeList(listKey, dayKey) {
      var any = ctx.shifts.some(function (s) { return out[dayKey + ':' + s.k] != null; }); if (!any) return;
      var base = known(out[listKey]) ? String(out[listKey]).split(',') : null; if (!base || base.length !== ctx.shifts.length) base = ctx.shifts.map(function () { return '?'; });
      ctx.shifts.forEach(function (s) { var v = out[dayKey + ':' + s.k]; if (v != null && v !== '' && known(v)) base[s.k] = String(v); delete out[dayKey + ':' + s.k]; });
      out[listKey] = base.join(',');
    }
    mergeList('dailyPaid', 'paid'); mergeList('deductions', 'ded');
    return { ev: out, ignored: ignored };
  }

  // ---------- v3: proof as bounds, separately for start and end ----------
  // kinds: exact | notAfter (it happened at or before t: "had left by", "already working by")
  //        notBefore (at or after t: "still working at") | approx (t ± w minutes, default 15) | unknown
  var TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;
  function parseObs(o) {
    if (o == null || o === '') return { kind: 'unknown' };
    if (typeof o === 'string') { var m = /(exact|notAfter|notBefore|approx|unknown)\s*(\d{1,2}:\d{2})?\s*(?:\u00b1|\+-|w)?\s*(\d+)?/.exec(o); return m ? { kind: m[1], t: m[2], w: m[3] != null ? +m[3] : null } : { kind: 'unknown' }; }
    return o;
  }
  function parseProof(v) {
    if (typeof v === 'string') { var a = /start\s*[:=]?\s*([^;]+)/.exec(v), b = /end\s*[:=]?\s*([^;]+)/.exec(v); return { start: parseObs(a && a[1]), end: parseObs(b && b[1]) }; }
    return { start: parseObs(v && v.start), end: parseObs(v && v.end) };
  }
  function obsRange(o, ref, isEnd) {
    var INF = Infinity; if (!o || o.kind === 'unknown' || !o.t || !TIME_RE.test(String(o.t))) return [-INF, INF];
    var t = toMin(o.t); if (isEnd && t < ref - 120) t += 1440;   // clock-out after midnight
    var w = o.w != null && isFinite(o.w) ? Math.abs(+o.w) : 15;
    switch (o.kind) { case 'exact': return [t, t]; case 'notAfter': return [-INF, t]; case 'notBefore': return [t, INF]; case 'approx': return [t - w, t + w]; }
    return [-INF, INF];
  }
  function applyProof(ctx, ev) {
    Object.keys(ev).forEach(function (key) {
      var m = /^proof:(\d+)$/.exec(key); if (!m || !known(ev[key])) return; var s = ctx.shifts[+m[1]]; if (!s) return;
      var p = parseProof(ev[key]), a = obsRange(p.start, s.inMin, false), b = obsRange(p.end, s.inMin, true);
      if (a[0] === a[1] && b[0] === b[1] && isFinite(a[0]) && isFinite(b[0])) {   // exact at both ends: a real correction
        var e = b[0] <= a[0] ? b[0] + 1440 : b[0]; s.inMin = a[0]; s.outMin = e; s.span = e - a[0]; s.corrected = true; ev['myEvidence:' + m[1]] = 'confirms'; return;
      }
      var lo = b[0] - a[1], hi = b[1] - a[0];   // worked span lies in [lo, hi]; an unknown end makes it unbounded, never filled from the record
      s.bounds = { lo: lo, hi: hi, start: p.start, end: p.end };
      ev['myEvidence:' + m[1]] = hi < s.span ? 'contradicts' : (lo >= s.span ? 'confirms' : 'bounded');
    });
  }

  // ---------- v3: the day ledger ----------
  // Once daily paid hours are known, every short minute is attributed to exactly one day and one reason
  // (a deducted break, or a time difference), and each is supported, explained, or still open. Nothing is counted twice.
  var DAY_KINDS = { autoBreak: 1, missing: 1, clockDiff: 1, recordDiff: 1, multiPayroll: 1, multiRecord: 1 };
  // Rounding can only be checked against real punches. With remembered or scheduled times, a few minutes' difference
  // is just imprecise times, so it goes to the day ledger (open, never supported) instead of being explained as rounding.
  function dayLevel(h, ctx) { return h.parts.length > 0 && h.parts.every(function (x) { return DAY_KINDS[x.kind] || (x.kind === 'round' && !allClock(ctx)); }); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function spanBounds(ctx, ev, s) {
    if (s.corrected || s.source === 'clock' || ev['myEvidence:' + s.k] === 'confirms') return { lo: s.span, hi: s.span, exact: true };
    if (s.bounds) return { lo: s.bounds.lo, hi: s.bounds.hi, exact: false, bounded: true };
    return { lo: -Infinity, hi: Infinity, exact: false, contradicted: ev['myEvidence:' + s.k] === 'contradicts' };
  }
  function ledger(ctx, ev, done) {
    var n = ctx.shifts.length, paid = listMinutes(ev.dailyPaid, n, 60), dedL = listMinutes(ev.deductions, n, 1);
    if (!paid || !paid.some(function (p) { return p != null; })) return null;
    var days = ctx.shifts.map(function (s) {
      var k = s.k, r = s.span - s.breakMin, p = paid[k];
      var d = { k: k, id: s.id, label: s.label, date: s.date, source: s.corrected ? 'corrected' : s.source, recorded: r, paid: p, short: null, sup: 0, open: 0, expl: 0, more: 0, lines: [], needs: [] };
      if (p == null) { d.status = 'notCompared'; if (!done.dailyPaid) d.needs.push('dailyPaid'); return d; }
      var short = r - p; d.short = short;
      if (short <= 0) { d.more = -short; d.status = short === 0 ? 'match' : 'paidMore'; return d; }
      var ded = dedL ? dedL[k] : null;
      if (ded == null && (p === 0 || s.breakMin >= 30 || ev.breakLine === 'no')) ded = p === 0 ? 0 : s.breakMin;
      d.deduction = ded;
      var candidate = ded == null, extra = candidate ? Math.max(0, 30 - s.breakMin) : Math.max(0, ded - s.breakMin);
      var bp = Math.min(short, extra), rest = short - bp, took = ev['took:' + k], sb = spanBounds(ctx, ev, s);
      if (bp > 0) {
        if (took === 'took') { d.expl += bp; d.lines.push({ part: 'break', min: bp, state: 'explained', candidate: candidate }); }
        else if (took === 'worked' && (!candidate || sb.exact)) { d.sup += bp; d.lines.push({ part: 'break', min: bp, state: 'supported', candidate: candidate }); }
        else {
          d.open += bp; var nk = null;
          if (candidate && !done.deductions) nk = 'deductions';
          else if (candidate && !done.breakLine && !done['took:' + k]) nk = 'breakLine';
          else if (!done['took:' + k]) nk = 'took:' + k;
          else if (took === 'worked' && candidate && !done['myEvidence:' + k]) nk = 'myEvidence:' + k;
          d.lines.push({ part: 'break', min: bp, state: 'open', candidate: candidate, took: took || null }); if (nk) d.needs.push(nk);
        }
      }
      if (rest > 0) {
        var spanP = s.span - rest, rs = clamp(sb.lo - spanP, 0, rest), rm = clamp(sb.hi - spanP, 0, rest), ro = rm - rs;
        d.sup += rs; d.expl += rest - rm; d.open += ro;
        d.lines.push({ part: 'time', min: rest, supported: rs, open: ro, explained: rest - rm, bounded: !!sb.bounded, contradicted: !!sb.contradicted, exact: !!sb.exact });
        if (ro > 0) {
          if (sb.contradicted && !s.corrected && !done['correctedTimes:' + k]) d.needs.push('correctedTimes:' + k);
          else if (!done['myEvidence:' + k] && !sb.bounded) d.needs.push('myEvidence:' + k);
        }
      }
      d.status = d.open > 0 ? 'open' : (d.sup > 0 ? (d.expl > 0 ? 'mixed' : 'supported') : 'explained');
      return d;
    });
    var rates = baseRates(ctx), complete = days.every(function (d) { return d.paid != null; });
    var base = days.map(function (d) { return d.paid != null ? d.paid : d.recorded; });
    var g0 = payFrom(ctx, base, rates, 'week'), stubMin = ctx.stub.reg + ctx.stub.ot;
    // consistency: hours read to 0.01 h stand for anything within \u00b10.3 min of the figure, so the stub must fall inside the pay
    // those figures could represent (the ledger itself then works in whole minutes)
    var raw = String(ev.dailyPaid).split(',').map(function (x) { return parseFloat(x) * 60; });
    var edge = function (dm) { return payFrom(ctx, days.map(function (d, i) { return d.paid != null && isFinite(raw[i]) ? Math.max(0, raw[i] + dm) : d.recorded; }), rates, 'week'); };
    var gLo = edge(-0.3), gHi = edge(0.3), nPaid = days.filter(function (d) { return d.paid != null; }).length;
    var consistent = complete ? (stubMin >= gLo.reg + gLo.ot - 1 && stubMin <= gHi.reg + gHi.ot + 1 && ctx.stub.gross >= gLo.gross - ctx.tol && ctx.stub.gross <= gHi.gross + ctx.tol)
                              : days.reduce(function (a, d) { return a + (d.paid || 0); }, 0) <= stubMin + 1;
    var withSup = base.map(function (m, k) { return m + days[k].sup; }), g1 = payFrom(ctx, withSup, rates, 'week').gross;
    var maxCents = payFrom(ctx, days.map(function (d) { return d.recorded - d.expl; }), rates, 'week').gross - ctx.stub.gross;
    // documented shortfalls are not netted against days where your own (undocumented) record shows less than payroll paid
    var supCents = Math.max(0, g1 - g0.gross), knownOpen = Math.max(0, payFrom(ctx, withSup.map(function (m, k) { return m + days[k].open; }), rates, 'week').gross - g1);
    var openCents = knownOpen + (complete ? 0 : Math.max(0, maxCents - supCents - knownOpen));
    days.forEach(function (d) {
      var one = base.slice(); one[d.k] += d.sup; d.supCents = payFrom(ctx, one, rates, 'week').gross - g0.gross;
      var two = base.slice(); two[d.k] += d.sup + d.open; d.openCents = payFrom(ctx, two, rates, 'week').gross - g0.gross - d.supCents;
      d.explCents = Math.round(d.expl * rates[d.k] / 60);
    });
    var totalOpen = days.reduce(function (a, d) { return a + d.recorded - d.expl; }, 0) - stubMin;
    var unknownMin = complete ? 0 : Math.max(0, totalOpen - days.reduce(function (a, d) { return a + d.sup + d.open; }, 0));
    return { days: days, supCents: supCents, openCents: openCents, maxCents: maxCents, complete: complete, consistent: consistent, unknownMin: unknownMin };
  }
  var KEY_COST = { dailyPaid: 2, deductions: 1, breakLine: 1, took: 1, myEvidence: 2, correctedTimes: 1 };
  function ledgerNext(L, done) {
    var all = []; L.days.forEach(function (d) { d.needs.forEach(function (key) { if (!done[key]) all.push({ key: key, at: Math.max(1, d.open), k: d.k }); }); });
    var order = ['dailyPaid', 'deductions', 'breakLine'];
    for (var i = 0; i < order.length; i++) if (all.some(function (x) { return x.key === order[i]; })) return order[i];
    all.sort(function (a, b) { var ca = KEY_COST[a.key.split(':')[0]] || 1, cb = KEY_COST[b.key.split(':')[0]] || 1; return b.at / cb - a.at / ca || a.k - b.k; });
    return all.length ? all[0].key : null;
  }
  function dur(m) { m = Math.round(Math.abs(m)); var h = Math.floor(m / 60), r = m % 60; return h ? h + ' h' + (r ? ' ' + r + ' min' : '') : r + ' min'; }
  function dayReasons(ctx, d) {
    var out = [];
    d.lines.forEach(function (l) {
      if (l.part === 'break') {
        if (l.state === 'supported') out.push({ state: 'supported', text: l.candidate ? d.label + ': ' + dur(l.min) + ' short, and you worked through any break' : d.label + ': the timecard deducted a ' + dur(l.min) + ' break you worked through' });
        else if (l.state === 'explained') out.push({ state: 'explained', text: d.label + ': you took the ' + dur(l.min) + ' break, so the deduction is right' });
        else out.push({ state: 'open', text: l.candidate ? d.label + ': ' + dur(l.min) + ' short; it could be a meal deduction' : d.label + ': ' + dur(l.min) + ' break deducted; not yet confirmed whether you took it' });
      } else {
        if (l.supported > 0) out.push({ state: 'supported', text: d.label + ': your ' + (d.source === 'clock' ? 'clock records' : d.source === 'corrected' ? 'corrected times' : 'proof') + ' show ' + dur(l.supported) + ' more than payroll paid' });
        if (l.explained > 0) out.push({ state: 'explained', text: d.label + ': your proof shows you worked ' + dur(l.explained) + ' less than your record' });
        if (l.open > 0) out.push({ state: 'open', text: d.label + ': ' + dur(l.open) + ' ' + (l.contradicted ? 'in question: your proof shows different times, but not the exact ones' : l.bounded ? 'not settled by your proof' : 'depends on your ' + (d.source === 'schedule' ? 'schedule, which shows planned time' : 'memory of the times')) });
      }
    });
    if (d.status === 'notCompared') out.push({ state: 'open', text: d.label + ': daily hours not compared yet' });
    if (d.status === 'paidMore') out.push({ state: 'info', text: d.label + ': payroll paid ' + dur(d.more) + ' more than your record' });
    return out;
  }
  function names(list) { return list.length <= 1 ? (list[0] || '') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]; }
  function ledgerConclusion(ctx, L, next, ev) {
    var tol = ctx.tol, S = L.supCents, O = L.openCents, reasons = [];
    L.days.forEach(function (d) { reasons = reasons.concat(dayReasons(ctx, d)); });
    var supD = L.days.filter(function (d) { return d.sup > 0; }).map(function (d) { return d.label; });
    var openD = L.days.filter(function (d) { return d.open > 0 || (d.status === 'notCompared' && O > tol); }).map(function (d) { return d.label; });
    var breakWorked = L.days.some(function (d) { return d.lines.some(function (l) { return l.part === 'break' && l.state === 'supported'; }); });
    var dep = breakWorked ? ' This rests on your account that you worked through ' + (supD.length > 1 ? 'those breaks' : 'that break') + '.' : '';
    var base = { reasons: reasons, days: L.days, supportedCents: S, openCents: O };
    function mk(o) { for (var x in base) if (!(x in o)) o[x] = base[x]; return o; }
    // the causes the ledger states, in the benchmark's vocabulary
    var cz = {}, timeDays = L.days.filter(function (d) { return d.lines.some(function (l) { return l.part === 'time' && l.supported > 0; }); });
    if (breakWorked) cz.autoBreak = 1;
    if (timeDays.length === 1) cz[timeDays[0].paid === 0 ? 'missing' : 'clockDiff'] = 1; else if (timeDays.length > 1) cz.multiPayroll = 1;
    base.cause = Object.keys(cz).sort().join('+') || null;
    if (S > tol && O <= tol) return mk({ type: 'supported', text: 'Supported: ' + money(S) + ' for ' + names(supD) + '.' + dep + ' Payroll can confirm.', owedCents: S });
    if (S > tol) return mk({ type: 'partial', text: 'Supported so far: ' + money(S) + ' (' + names(supD) + '). Still open: up to ' + money(O) + ' (' + names(openD) + ').' + dep, owedCents: S, owedRange: [S, S + O] });
    if (O <= tol) return mk({ type: 'supported', cause: null, text: 'The missing time is explained, so no underpayment is shown. ' + reasons.filter(function (r) { return r.state === 'explained'; }).map(function (r) { return r.text; }).join('. ') + '.', owedCents: 0 });
    var openDays = L.days.filter(function (d) { return d.open > 0; });
    var scheduleOnly = !next && openDays.length && openDays.every(function (d) { return d.source === 'schedule' && d.lines.every(function (l) { return l.part !== 'break' || l.state !== 'open'; }) && ev['myEvidence:' + d.k] === 'unavailable'; });
    if (scheduleOnly) return mk({ type: 'notShown', text: 'No underpayment shown yet. The remaining difference (up to ' + money(O) + ') is between your schedule and payroll\u2019s record for ' + names(openD) + '. A schedule shows planned hours, not hours worked. If you did work those times, a punch photo, text or receipt from that day would change this.', owedCents: 0, owedRange: [0, O] });
    if (!next && openDays.length && openDays.every(function (d) { return d.source === 'memory' && d.lines.every(function (l) { return l.part !== 'break' || l.state !== 'open'; }); }))
      return mk({ type: 'calculated', text: 'Calculated difference: up to ' + money(O) + ' for ' + names(openD) + ', if your remembered times are right. It is not supported yet: nothing documents those times.', owedRange: [0, O] });
    return mk({ type: 'unresolved', text: 'Not settled yet: up to ' + money(O) + ' is open for ' + names(openD) + '.' + (next ? '' : ' The evidence that would settle it is not available, so ask payroll for the punch detail for ' + (openD.length > 1 ? 'those days' : 'that day') + '.'), owedRange: [0, O] });
  }

  // ---------- v3: input checks ----------
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  function validate(input) {
    var errors = [], warnings = [];
    function num(v) { return v !== '' && v != null && isFinite(+v); }
    if (input.payType && input.payType !== 'hourly') return { unsupported: input.payType, errors: errors, warnings: warnings };
    if (!num(input.rate) || +input.rate <= 0) errors.push({ field: 'rate', msg: 'Enter your hourly rate (a number above 0).' });
    if (input.rateChange && input.rateChange.date) {
      if (!DATE_RE.test(input.rateChange.date)) errors.push({ field: 'rateChange', msg: 'Enter the date your new rate started.' });
      if (!num(input.rateChange.newRate) || +input.rateChange.newRate <= 0) errors.push({ field: 'rateChange', msg: 'Enter the new hourly rate.' });
    }
    var st = input.stub || {};
    if (!num(st.regHours) || +st.regHours < 0) errors.push({ field: 'stub.regHours', msg: 'Enter the regular hours printed on your stub.' });
    if (st.otHours != null && st.otHours !== '' && (!num(st.otHours) || +st.otHours < 0)) errors.push({ field: 'stub.otHours', msg: 'Overtime hours must be a number (0 if none).' });
    if (!num(st.gross) || +st.gross < 0) errors.push({ field: 'stub.gross', msg: 'Enter the gross pay printed on your stub.' });
    if (st.net != null && st.net !== '' && (!num(st.net) || +st.net < 0)) errors.push({ field: 'stub.net', msg: 'Take-home pay must be a number, or leave it blank.' });
    var pr = input.period;
    if (pr && (pr.start || pr.end)) {
      if (!DATE_RE.test(pr.start || '') || !DATE_RE.test(pr.end || '')) errors.push({ field: 'period', msg: 'Enter both pay period dates.' });
      else if (dayNum(pr.end) < dayNum(pr.start)) errors.push({ field: 'period', msg: 'The pay period ends before it starts.' });
      else if (dayNum(pr.end) - dayNum(pr.start) > 31) warnings.push('The pay period is longer than a month. Check the dates.');
    }
    var sh = input.shifts || [], iv = [];
    if (!sh.length) errors.push({ field: 'shifts', msg: 'Add at least one shift.' });
    sh.forEach(function (s, i) {
      var f = 'shift:' + (s.id != null ? s.id : i), ok = s.date && DATE_RE.test(s.date) && isFinite(dayNum(s.date)), name = ok ? dayLabel(s.date) : 'Shift ' + (i + 1);
      if (!ok) { errors.push({ field: f, msg: name + ': enter a date.' }); return; }
      if (!TIME_RE.test(String(s.in)) || !TIME_RE.test(String(s.out))) { errors.push({ field: f, msg: name + ': enter a start and end time.' }); return; }
      var a = toMin(s.in), b = toMin(s.out);
      if (a === b) { errors.push({ field: f, msg: name + ': start and end are the same time.' }); return; }
      if (b < a) b += 1440;
      var br = s.breakMin === '' || s.breakMin == null ? 0 : +s.breakMin;
      if (!isFinite(br) || br < 0) errors.push({ field: f, msg: name + ': break minutes must be 0 or more.' });
      else if (br >= b - a) errors.push({ field: f, msg: name + ': the ' + br + '-minute break is as long as the shift.' });
      if (b - a > 16 * 60) warnings.push(name + ': this shift is longer than 16 hours. Check the times.');
      var abs = dayNum(s.date) * 1440; iv.push({ a: abs + a, b: abs + b, name: name, f: f, key: s.date + '|' + s.in + '|' + s.out });
    });
    iv.sort(function (x, y) { return x.a - y.a; });
    for (var j = 1, end = iv.length ? iv[0].b : 0, last = iv[0]; j < iv.length; j++) {
      if (iv[j].key === last.key) errors.push({ field: iv[j].f, msg: iv[j].name + ': this shift is entered twice.' });
      else if (iv[j].a < end) errors.push({ field: iv[j].f, msg: iv[j].name + ': this shift overlaps ' + last.name + '.' });
      if (iv[j].b > end) { end = iv[j].b; last = iv[j]; }
    }
    // US daylight-saving changes happen at 2 AM on the second Sunday of March and the first Sunday of November.
    // Hours here are clock times, so an overnight shift across that change can be an hour off. Say so; don't guess.
    (input.shifts || []).forEach(function (sh) {
      if (!sh || !sh.date || !sh.in || !sh.out) return; var a = sh.in.split(':'), b = sh.out.split(':'), im = +a[0] * 60 + +a[1], om = +b[0] * 60 + +b[1];
      if (!(om < im && om >= 120)) return; var d = new Date(sh.date + 'T12:00:00Z'); if (isNaN(d)) return; var n = new Date(+d + 864e5), m = n.getUTCMonth(), dd = n.getUTCDate();
      if (n.getUTCDay() === 0 && ((m === 2 && dd >= 8 && dd <= 14) || (m === 10 && dd <= 7)))
        warnings.push('Your ' + dayLabel(sh.date) + ' shift runs past 2 AM on the night clocks ' + (m === 2 ? 'spring forward' : 'fall back') + '. These hours come from clock times, so you may have worked one hour ' + (m === 2 ? 'less' : 'more') + ' than shown. Check the hours your timecard gives that shift.');
    });
    if (input.workweekStart === '') warnings.push('No workweek start given, so every start day will be checked. Overtime is counted per workweek.');
    else if (input.workweekStart == null) warnings.push('No workweek start given, so Sunday was assumed. Overtime is counted per workweek.');
    return { errors: errors, warnings: warnings };
  }

  // ---------- v3: the payroll message, day by day ----------
  // A short payroll question built only from the per-day ledger: supported days are raised, open days get a record request,
  // explained days are left out. Returns '' when nothing is worth asking about.
  var MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function longDate(d) { var p = d.split('-'); return dayLabel(d).split(' ')[0] + ', ' + MON3[+p[1] - 1] + ' ' + (+p[2]); }
  function dateList(a) { return a.length < 3 ? a.join(' and ') : a.slice(0, -1).join('; ') + '; and ' + a[a.length - 1]; }   // dates contain commas
  function minAdj(m) { return m < 60 ? m + '-minute' : dur(m); }
  function inquiryDays(ctx, o, L) {
    var ask = [], req = [], brk = [];
    L.days.forEach(function (d) {
      var s = ctx.shifts[d.k], t = fmtTime(s.inMin) + '\u2013' + fmtTime(s.outMin), ld = longDate(d.date);
      var src = s.corrected ? 'proof' : s.source === 'clock' ? 'clock record' : s.source === 'schedule' ? 'schedule' : 'notes';
      d.lines.forEach(function (l) {
        if (l.part === 'break') {
          if (l.state === 'supported') ask.push(l.candidate ? 'Could you check my hours on ' + ld + ' (' + t + ')? I was paid ' + hrs(d.paid) + ' hours, and I did not take a break that day.'
                                                          : (brk.push({ min: l.min, ld: ld, t: t, at: ask.length }), null));
          else if (l.state === 'open') req.push(l.took === 'unsure' ? 'For ' + ld + ', I\u2019m not sure whether I took the break the timecard deducted. Could I see the break record for that shift?'
                                              : l.candidate ? 'For ' + ld + ' (' + t + '), I was paid ' + hrs(d.paid) + ' hours. Could I see whether a break was deducted that day?'
                                              : 'Could I see the break record for ' + ld + '? The timecard shows a ' + minAdj(l.min) + ' deduction.');
        } else {
          if (l.supported > 0) ask.push('Could you check ' + ld + '? My ' + src + (src === 'notes' ? ' show ' : ' shows ') + (l.open > 0 ? 'at least ' + hrs(d.paid + l.supported) + ' hours' : t) + ', and I was paid ' + hrs(d.paid) + ' hours.');
          else if (l.open > 0) req.push('Could I see the punch times for ' + ld + '? I was paid ' + hrs(d.paid) + ' hours, and my ' + src + ' show' + (src === 'notes' ? '' : 's') + ' ' + t + '.');
        }
      });
    });
    // worked-through deductions of the same length are asked about together, in date order
    var groups = {}; brk.forEach(function (b) { (groups[b.min] = groups[b.min] || []).push(b); });
    Object.keys(groups).forEach(function (m) { var g = groups[m], one = g.length === 1;
      ask[g[0].at] = 'Could you check the ' + minAdj(+m) + ' break deduction' + (one ? '' : 's') + ' on ' + (one ? g[0].ld + ' (' + g[0].t + ')' : dateList(g.map(function (b) { return b.ld; }))) + '? I worked through ' + (one ? 'that break' : 'those breaks') + '.'; });
    ask = ask.filter(function (x) { return x; });
    if (!ask.length && !req.length) return '';
    var p = ctx.period ? longDate(ctx.period.start) + '\u2013' + longDate(ctx.period.end) : 'this pay period';
    var lines = ['Hi, I have a question about my pay for ' + p + '.', ''];
    ask.concat(req).forEach(function (x) { lines.push(x); });
    if (ask.length) lines.push('', 'If a correction is needed, could you let me know how it will be paid?');
    lines.push('', 'Thank you,', '[your name]');
    return lines.join('\n');
  }

  // Without the daily timecard nothing can be pinned to a day, so the message asks for the records instead of claiming anything.
  function requestRecords(ctx, o, haveDaily, lead) {
    var p = ctx.period ? longDate(ctx.period.start) + '\u2013' + longDate(ctx.period.end) : 'this pay period';
    var src = ctx.shifts.every(function (s) { return s.source === 'clock' && !s.corrected; }) ? 'clock records' : ctx.shifts.every(function (s) { return s.source === 'schedule'; }) ? 'schedule' : ctx.shifts.every(function (s) { return s.source === 'memory'; }) ? 'notes' : 'records';
    return ['Hi, I have a question about my pay for ' + p + '.', '',
      'My ' + src + (src === 'schedule' ? ' shows ' : ' show ') + hrs(o.recordedMin) + ' hours for this period, and the stub pays ' + hrs(o.paidMin) + ' hours (' + money(o.stubGross) + ' gross). ' + (haveDaily ? 'The daily totals I can see don\u2019t explain the difference.' : 'I don\u2019t have the daily detail, so I can\u2019t tell where the difference is.') + (lead ? ' ' + lead : ''),
      'Could I see the daily paid hours, punch times and any break deductions for ' + dateList(ctx.shifts.map(function (s) { return longDate(s.date); })) + '?']
      .concat(o.expectedOtMin > (o.stubOtMin || 0) + 0.6 ? ['My record has ' + hrs(o.expectedOtMin) + ' hours over 40 in a workweek, and the stub shows ' + hrs(o.stubOtMin || 0) + ' overtime hours. Could you confirm how overtime was calculated for this period?'] : [])
      .concat(['', 'Thank you,', '[your name]']).join('\n');
  }

  // ---------- main ----------
  var DAYNAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  function wwUnknown(input) { return !!input && input.workweekStart === ''; }  // '' is the page's "I don't know"; a missing value keeps the documented Sunday default
  function supOf(r) { var c = r.conclusion || {}; return c.supportedCents != null ? c.supportedCents : (c.type === 'supported' || c.type === 'partial' ? c.owedCents || 0 : 0); }
  function openOf(r) { var c = r.conclusion || {}; return c.openCents != null ? c.openCents : (c.owedRange ? Math.max(0, c.owedRange[1] - supOf(r)) : 0); }
  // Overtime is counted per workweek, so an unknown start day is never silently treated as Sunday. All seven start
  // days are run on the same evidence. If they agree, the result stands as is. If they disagree, only amounts
  // supported under every start day are called supported, and the draft asks payroll for the workweek definition.
  // When the hours themselves match, the decision is "ask when the workweek starts" (type 'workweek'); when they
  // differ, the day-level investigation and its questions are kept and the workweek question is added.
  function investigateUnknownWeek(input, evidence) {
    var runs = DAYNAMES.map(function (n, w) { var i2 = {}; for (var k in input) i2[k] = input[k]; i2.workweekStart = w; return investigate(i2, evidence, { wwTry: true }); });
    var base = runs[0], drop = function (ws) { return (ws || []).filter(function (x) { return !/^No workweek start given/.test(x); }); };
    if (base.invalid || base.unsupported) return base;
    var sig = function (r) { return (r.conclusion || {}).type + '|' + supOf(r) + '|' + openOf(r) + '|' + (r.observed ? r.observed.expectedGross : ''); };
    base.warnings = drop(base.warnings);
    if (runs.every(function (r) { return sig(r) === sig(base); })) { base.workweek = { known: false, matters: false }; return base; }
    var o = base.observed, tol = normalize(input).tol;
    var outs = runs.map(function (r, w) { return { w: w, day: DAYNAMES[w], type: r.conclusion.type, sup: supOf(r), open: openOf(r), expected: r.observed.expectedGross, short: r.observed.expectedGross - o.stubGross }; });
    var firm = Math.min.apply(null, outs.map(function (x) { return x.sup; }));
    var worst = outs.reduce(function (a, b) { return b.short > a.short ? b : a; });
    var fits = outs.filter(function (x) { return x.short <= tol; }).map(function (x) { return x.day; });
    var shortDays = outs.filter(function (x) { return x.short > tol; });
    var hoursMatch = Math.abs(o.diffMin) < 1;
    var wwQ = 'Which day and time does the workweek start for overtime? The amount depends on it.';
    if (!hoursMatch) {
      var hi = Math.max.apply(null, outs.map(function (x) { return x.sup + x.open; }));
      base.workweek = { known: false, matters: true, hoursMatch: false, outs: outs, firmCents: firm, worstShortCents: Math.max(0, worst.short), worstDay: worst.day, fits: fits };
      var c0 = base.conclusion, c1 = {}; for (var kk in c0) c1[kk] = c0[kk];
      c1.supportedCents = firm; c1.openCents = Math.max(0, hi - firm); c1.owedRange = [firm, Math.max(firm, hi)];
      if (supOf(base) > firm) { c1.type = firm > 3 ? 'partial' : 'unresolved'; c1.owedCents = firm; }
      c1.text = (c0.text || '') + ' Overtime depends on which day your workweek starts, so only ' + money(firm) + ', the amount that holds for every start day, is counted as supported.';
      base.conclusion = c1;
      if (base.message) base.message = base.message.replace(/\n\nThank you,/, '\n' + wwQ + '\n\nThank you,');
      return base;
    }
    var text = 'Your hours match the stub, but the overtime depends on which day your workweek starts. ' +
      (fits.length ? 'If it starts on ' + list(fits) + ', the stub pays at least what your record comes to. ' : '') +
      (shortDays.length ? 'If it starts on ' + list(shortDays.map(function (x) { return x.day; })) + ', your record would come to ' + (shortDays.length > 1 ? 'up to ' : '') + money(worst.short) + ' more than the stub pays. That is an estimate for that start day, not an amount owed. ' : '') +
      'Ask payroll which day and time the workweek starts.';
    base.workweek = { known: false, matters: true, hoursMatch: true, outs: outs, firmCents: firm, worstShortCents: Math.max(0, worst.short), worstDay: worst.day, fits: fits };
    base.conclusion = { type: 'workweek', text: text, supportedCents: firm, openCents: Math.max(0, worst.short - firm), owedRange: [firm, Math.max(firm, worst.short)], reasons: [] };
    base.discrepancy = true; base.ledger = null; base.dayMode = false;
    var sameNext = runs.every(function (r) { return (r.next && r.next.key) === (base.next && base.next.key); }); if (!sameNext) base.next = null;
    var p = base.ctx.period ? longDate(base.ctx.period.start) + '\u2013' + longDate(base.ctx.period.end) : 'this pay period';
    var src = base.ctx.shifts.every(function (s) { return s.source === 'clock'; }) ? 'clock records show ' : base.ctx.shifts.every(function (s) { return s.source === 'schedule'; }) ? 'schedule shows ' : 'records show ';
    base.message = ['Hi, I have a question about my pay for ' + p + '.', '',
      'My ' + src + hrs(o.recordedMin) + ' hours, and the stub pays ' + hrs(o.paidMin) + ' hours' + (o.stubOtMin ? ', including ' + hrs(o.stubOtMin) + ' overtime hours' : '') + '. To check how the overtime was counted, could you tell me which day and time the workweek starts?',
      'Could I also see the punch report for this period, so I can see which hours fall in each workweek?', '', 'Thank you,', '[your name]'].join('\n');
    return base;
  }
  function list(a) { return a.length < 3 ? a.join(' or ') : a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1]; }
  function investigate(input, evidence, opts) {
    opts = opts || {}; evidence = evidence || {};
    if (!opts.wwTry && wwUnknown(input) && input.shifts && input.shifts.length) return investigateUnknownWeek(input, evidence);
    var V = validate(input || {});
    if (V.unsupported) return { unsupported: true, errors: [], warnings: V.warnings, next: null, explanations: [], log: [], notes: [], uncertainty: [], observed: null, live: 0,
      conclusion: { type: 'unsupported', text: 'Tally checks hourly pay only. Tips, salary, piece rate and commission follow different rules, so it does not calculate this paycheck.' }, message: '' };
    if (V.errors.length) return { invalid: true, errors: V.errors, warnings: V.warnings, next: null, explanations: [], log: [], notes: [], uncertainty: [], observed: null, live: 0,
      conclusion: { type: 'invalid', text: V.errors.length === 1 ? 'Fix one entry first: ' + V.errors[0].msg : 'Fix ' + V.errors.length + ' entries first.' }, message: '' };
    var ctx = normalize(input), raw = recorded(ctx), rawPay = payFrom(ctx, raw, baseRates(ctx), 'week');
    if (!ctx.shifts.length) return { invalid: true, errors: [{ field: 'period', msg: 'None of your shifts fall inside this pay period.' }], warnings: V.warnings, next: null, explanations: [], log: [], notes: [], uncertainty: [], observed: null, live: 0,
      conclusion: { type: 'invalid', text: 'None of your shifts fall inside this pay period. Check the dates.' }, message: '' };
    var RES = resolveEvidence(ctx, evidence); evidence = RES.ev;
    // deductions and the yes/no break question come from the same timecard as the daily hours
    if (evidence.dailyPaid === 'unavailable') { if (evidence.deductions == null) evidence.deductions = 'unavailable'; if (evidence.breakLine == null) evidence.breakLine = 'unavailable'; }
    var ev = applyCorrections(ctx, evidence); applyProof(ctx, ev); var corrected = ctx.shifts.some(function (s) { return s.corrected; });
    var rec = recorded(ctx), recPay = payFrom(ctx, rec, baseRates(ctx), 'week');
    var observed = { recordedMin: recPay.reg + recPay.ot, paidMin: ctx.stub.reg + ctx.stub.ot, diffMin: ctx.stub.reg + ctx.stub.ot - (recPay.reg + recPay.ot),
                     expectedGross: recPay.gross, stubGross: ctx.stub.gross, diffCents: ctx.stub.gross - recPay.gross, expectedOtMin: recPay.ot, stubOtMin: ctx.stub.ot,
                     originalRecordedMin: rawPay.reg + rawPay.ot, originalExpectedGross: rawPay.gross, corrected: corrected, source: ctx.source };
    var notes = [];
    ctx.outsidePeriod.forEach(function (s) { notes.push('Your ' + s.label + ' shift falls outside this pay period (' + ctx.period.start + ' to ' + ctx.period.end + '), so it belongs on a different paycheck. Tally left it out. This is not an error.'); });
    if (ctx.stub.net != null && ctx.stub.net < ctx.stub.gross) notes.push('Your take-home (' + money(ctx.stub.net) + ') is ' + money(ctx.stub.gross - ctx.stub.net) + ' less than gross. That gap is taxes and deductions listed on your stub; Tally checks gross pay only.');
    if (corrected) notes.push('Some times were corrected from your proof. Tally now uses the corrected times.');
    var en = enumerate(ctx), p0 = payFrom(ctx, rec, baseRates(ctx), 'week'), log = [], done = {}, unavailable = {}, tier = 'single';
    var generic = en.matched ? [] : multiDay(ctx, ev, p0);
    function applyEvidence(list, record) {
      var live = list.slice();
      Object.keys(ev).forEach(function (key) {
        var ans = ev[key]; done[key] = 1; if (/^proof:/.test(key)) { done['myEvidence:' + key.split(':')[1]] = 1; done['correctedTimes:' + key.split(':')[1]] = 1; }
        if (!known(ans)) { unavailable[key] = 1; if (record) log.push({ key: extKey(ctx, key), answer: ans, removed: [] }); return; }
        if (/^(correctedTimes|proof|took):/.test(key) || ans === 'bounded') { if (record) log.push({ key: extKey(ctx, key), answer: ans, removed: [] }); return; }
        var removed = [];
        live = live.filter(function (h) { var ok = answerMatches(h.predictions[key], ans); if (!ok) removed.push(h.label); return ok; });
        if (record) log.push({ key: extKey(ctx, key), answer: ans, removed: removed });
      });
      return live;
    }
    var all = en.singles.concat(generic), live = applyEvidence(all, true);
    // Documented times outrank "your record may be wrong": rule those out on documented days.
    function recordDisputed(h) { return h.parts.some(function (x) {
      if (x.kind === 'recordDiff') return documented(ctx, ev, x.k);
      if (x.kind === 'multiRecord') return x.days ? x.days.length > 0 && x.days.every(function (k) { return documented(ctx, ev, k); }) : allClock(ctx) && ctx.source === 'clock';
      return false; }); }
    var docRemoved = live.filter(recordDisputed);
    if (docRemoved.length) { live = live.filter(function (h) { return !recordDisputed(h); }); log.push({ key: 'documentedTimes', answer: ctx.source === 'clock' ? 'clock records' : 'proof', removed: docRemoved.map(function (h) { return h.label; }) }); }
    var nonGeneric = live.filter(function (h) { return !h.generic; });
    if (nonGeneric.length === 0 && en.pairs.length) { var lp = applyEvidence(en.pairs, false).filter(function (h) { return !recordDisputed(h); }); if (lp.length) { tier = 'pair'; all = all.concat(en.pairs); live = live.concat(lp); } }
    var discrepancy = !(Math.abs(observed.diffMin) < 0.6 && Math.abs(observed.diffCents) <= ctx.tol);
    // ---- v3: once daily hours are in and every remaining explanation is about specific days, the day ledger decides
    var L = null, dayMode = false;
    if (discrepancy && live.length && live.every(function (h) { return dayLevel(h, ctx); })) { L = ledger(ctx, ev, done); dayMode = !!L && L.consistent; }
    var budgetLeft = Object.keys(evidence).length < 8;   // a short useful answer beats a long interrogation
    // ---- next check
    var next = null;
    if (dayMode) { var lk = budgetLeft ? ledgerNext(L, done) : null; if (lk) next = packCheck(ctx, lk, { worstCaseRemaining: null, reason: 'This settles the largest open amount for the least effort.' }); }
    else if (discrepancy) {
      ctx.shifts.forEach(function (s) { if (!next && evidence['myEvidence:' + s.k] === 'contradicts' && !s.corrected && !done['correctedTimes:' + s.k]) next = packCheck(ctx, 'correctedTimes:' + s.k, { worstCaseRemaining: null, reason: 'Your proof disagrees with what you entered. Enter the times it shows.' }); });
      if (!next) next = minimaxCheck(ctx, live, done);
      if (!next) {
        var ordered = live.slice().sort(function (a, b) { return b.owedCents - a.owedCents; });
        for (var i = 0; i < ordered.length && !next; i++) {
          var nd = needs(ctx, ev, ordered[i], false).filter(function (k) { return k !== 'unavailable' && !done[k]; });
          if (nd.length) next = packCheck(ctx, nd[0], { confirm: true, worstCaseRemaining: live.length, reason: 'Needed before Tally can treat \u201c' + ordered[i].label + '\u201d as supported.' });
        }
      }
    }
    // ---- conclusion
    var owedVals = {}; live.forEach(function (h) { owedVals[h.owedCents] = 1; });
    var owedList = Object.keys(owedVals).map(Number).sort(function (a, b) { return a - b; }), range = [owedList[0], owedList[owedList.length - 1]];
    var posOK = function (h) { return needs(ctx, ev, h, true).length === 0; }, fullOK = function (h) { return needs(ctx, ev, h, false).length === 0; };
    var concl, h1 = live[0];
    function scheduleOnly(h) { var n = needs(ctx, ev, h, true); return n.length > 0 && n.every(function (k) { var m = /^myEvidence:(\d+)$/.exec(k); return m && ctx.shifts[+m[1]].source === 'schedule' && !ctx.shifts[+m[1]].corrected && ev[k] === 'unavailable'; }); }
    function zeroText(h) {
      if (h.parts.some(function (x) { return x.kind === 'unlogged'; })) return 'Your timecard shows a day that is not in your list, and that explains the extra hours. You were not underpaid on this paycheck.';
      if (h.neutralRounding) return 'The difference matches rounding to the nearest 15 minutes. No underpayment is shown for this period. Rounding is only allowed if it evens out over time, which one paycheck cannot show, so compare a few more paychecks.';
      return 'The evidence supports that you were paid for the time you worked.';
    }
    if (dayMode) concl = ledgerConclusion(ctx, L, next, ev);
    else if (!discrepancy)
      concl = { type: 'noGap', text: corrected ? 'Your gross pay matches your corrected times.' : 'Your gross pay matches your own record for this period.' + (ctx.source === 'schedule' ? ' Your times are scheduled times. If you stayed later than scheduled, compare your actual punches.' : ''), owedCents: 0 };
    else if (live.length === 0 && observed.diffCents > ctx.tol && observed.diffMin >= -0.6)
      concl = { type: 'supported', text: 'You were paid more than your own record shows, in hours and in gross pay. That is not an underpayment. Tally can\u2019t tell why (it could be an extra shift, a bonus, or a payroll mistake in your favor).', owedCents: 0 };
    else if (live.length === 0)
      concl = { type: 'outside', text: 'None of the explanations Tally models fit what you found. Something else is going on. Ask payroll for your punch report for this period.', owedCents: null };
    else if (!next && live.some(function (h) { return h.owedCents > ctx.tol; }) && live.every(function (h) { return h.owedCents <= ctx.tol || scheduleOnly(h); })) {
      // the only evidence for the remaining difference is a schedule, and the worker has no proof for those days
      var sd = {}; live.forEach(function (h) { needs(ctx, ev, h, true).forEach(function (k) { sd[ctx.shifts[+k.split(':')[1]].label] = 1; }); });
      concl = { type: 'notShown', text: 'No underpayment shown yet. Payroll\u2019s record stands unless you find proof. The remaining difference (up to ' + money(range[1]) + ') is only between your schedule and payroll\u2019s record for ' + Object.keys(sd).join(', ') + ', and you have no proof for those days. A schedule shows planned hours, not hours worked. If you did work those times, a text, photo or receipt from that day would change this.', owedCents: 0, owedRange: range };
    }
    else if (live.length === 1 && h1.owedCents > ctx.tol && posOK(h1))
      concl = { type: 'supported', text: 'The evidence supports an underpayment of ' + money(h1.owedCents) + '. The likely cause: ' + h1.label + (h1.conditional ? ' (' + h1.conditional + ')' : '') + '. This is not proof of the cause. Payroll can confirm.', owedCents: h1.owedCents };
    else if (live.length === 1 && h1.owedCents > ctx.tol)
      concl = { type: 'calculated', text: 'Calculated difference: ' + money(h1.owedCents) + ', if your times are right. It is not a supported underpayment yet: ' + needs(ctx, ev, h1, true).map(function (k) { return whyText(ctx, k, ev); }).join('; ') + '.', owedRange: range };
    else if (live.length === 1 && fullOK(h1))
      concl = { type: 'supported', text: zeroText(h1), owedCents: 0 };
    else if (live.length === 1)
      concl = { type: 'unresolved', text: 'Probably not an underpayment, but not confirmed: ' + needs(ctx, ev, h1, false).map(function (k) { return whyText(ctx, k, ev); }).join('; ') + '.', owedRange: range };
    else if (owedList.length === 1 && range[0] > ctx.tol && live.every(posOK))
      concl = { type: 'supported', text: 'Every explanation still standing implies the same underpayment, and the evidence supports each one. The amount is supported even though the exact cause is not.', owedCents: range[0] };
    else if (range[0] > ctx.tol && !next && live.filter(function (h) { return h.owedCents === range[0]; }).every(posOK))   // the smallest amount is supported; every other explanation owes more
      concl = { type: 'partial', text: 'Every explanation still standing says you were underpaid by at least ' + money(range[0]) + '. Up to ' + money(range[1]) + ' depends on evidence you do not have.', owedCents: range[0], owedRange: range };
    else if (range[0] > ctx.tol)
      concl = { type: 'calculated', text: 'Calculated difference: ' + money(range[0]) + (range[1] !== range[0] ? ' to ' + money(range[1]) : '') + ', if your times are right. ' + live.length + ' explanations still fit, and none is supported yet.', owedRange: range };
    else
      concl = { type: 'unresolved', text: range[1] <= ctx.tol ? live.length + ' explanations fit these numbers, and none of them leaves you underpaid. Tally can\u2019t tell which one is right, but nothing here points to money owed to you.' : live.length + ' explanations fit these numbers. Depending on which one is right, the amount worth asking about is between $0.00 and ' + money(range[1]) + '. More evidence is needed.', owedRange: range };
    var uncertainty = ['Tally only models common causes. A cause outside its list can produce the same numbers.'];
    if (live.length > 1) uncertainty.push(live.length + ' explanations are still possible.');
    var anySrc = function (t) { return ctx.shifts.some(function (s) { return s.source === t && !s.corrected; }); };
    var daysOf = function (t) { return ctx.source !== 'mixed' ? 'Your times are' : 'Your times for ' + ctx.shifts.filter(function (s) { return s.source === t && !s.corrected; }).map(function (s) { return s.label; }).join(', ') + ' are'; };
    if (anySrc('schedule')) uncertainty.push(daysOf('schedule') + ' scheduled times. A schedule shows planned hours, not worked hours, so on its own it cannot show an underpayment.');
    if (anySrc('memory')) uncertainty.push(daysOf('memory').replace(/ are$/, ' come') + ' from memory. They can show a difference, but an underpayment needs documented times (punches, a text sent at clock-out, a receipt) or a deduction shown on the timecard.');
    if (ctx.shifts.some(function (s) { return s.unsure; })) uncertainty.push('You marked some times as unsure.');
    if (live.some(function (h) { return h.conditional; })) uncertainty.push('A break deduction is only an underpayment if you did not actually take the break.');
    if (live.some(function (h) { return h.generic; })) uncertainty.push('Several days could each be a little short. Tally cannot tell from totals alone whether payroll or your record is off on those days.');
    if (tier === 'single' && en.pairs.length && live.length) uncertainty.push('Two causes at once could also produce these numbers (' + en.pairs.length + ' combinations). Tally considers them only if your evidence rules out every single cause.');
    if (tier === 'pair') uncertainty.push('Your evidence ruled out every single cause, so Tally is now considering two causes at once. Treat these as less likely.');
    return { ctx: ctx, observed: observed, discrepancy: discrepancy, explanations: all.map(function (h) { var alive = live.indexOf(h) >= 0; return { id: h.id, label: h.label, owedCents: h.owedCents, conditional: h.conditional, causes: h.causes, generic: !!h.generic, live: alive, supported: alive && (h.owedCents > ctx.tol ? posOK(h) : fullOK(h)), paidPerShift: h.paidPerShift, predictions: h.predictions }; }),
             live: live.length, tier: tier, pairsAvailable: en.pairs.length, next: next, conclusion: concl, uncertainty: uncertainty, notes: notes, log: log,
             message: !discrepancy || (concl.owedRange && concl.owedRange[1] <= ctx.tol && observed.diffCents >= -ctx.tol && !supOf({ conclusion: concl })) ? '' : dayMode ? inquiryDays(ctx, observed, L) : (discrepancy && !known(ev.dailyPaid) && evidence.dailyPaid === 'unavailable' ? requestRecords(ctx, observed) : inquiry(ctx, observed, live, next, concl, ev)), helpers: { hrs: hrs, money: money, fmtTime: fmtTime, dur: dur },
             ledger: dayMode ? L : null, dayMode: dayMode, ledgerView: L || (known(ev.dailyPaid) ? ledger(ctx, ev, done) : null), ignoredEvidence: RES.ignored, warnings: V.warnings };   // ledgerView: per-day picture for display even when it does not decide
  }

  // Outside the per-day ledger the message never guesses a cause for the worker: it names the one supported
  // explanation when there is exactly one, and otherwise asks for the dated records that would settle it.
  function inquiry(ctx, o, live, next, concl, ev) {
    // with the daily timecard in hand, name the days where payroll's daily hours are below the worker's record
    if (dailyKnown(ev)) {
      var paid = listMinutes(ev.dailyPaid, ctx.shifts.length, 60), rec = recorded(ctx), short = [];
      ctx.shifts.forEach(function (s, k) { if (paid && paid[k] != null && rec[k] - paid[k] >= 1) short.push({ s: s, paid: paid[k], rec: rec[k] }); });
      if (short.length) {
        var supported = concl.type === 'supported' && concl.owedCents > 3, p = ctx.period ? longDate(ctx.period.start) + '\u2013' + longDate(ctx.period.end) : 'this pay period';
        var SRCN = { clock: 'clock record', schedule: 'schedule', memory: 'notes' }, lines = ['Hi, I have a question about my pay for ' + p + '.', ''];
        short.forEach(function (x) { var src = x.s.corrected ? 'proof' : SRCN[x.s.source] || 'notes';
          lines.push((supported ? 'Could you check ' : 'Could I see the punch times for ') + longDate(x.s.date) + '? My ' + src + (src === 'notes' ? ' show ' : ' shows ') + fmtTime(x.s.inMin) + '\u2013' + fmtTime(x.s.outMin) + (x.s.breakMin ? ' with a ' + dur(x.s.breakMin) + ' break' : '') + ' (' + hrs(x.rec) + ' hours), and I was paid ' + hrs(x.paid) + ' hours.' +
            (ctx.period && x.s.date === ctx.period.end && x.s.outMin > 1440 ? ' The shift ran past midnight into the next pay period: will the ' + hrs(x.s.outMin - 1440) + ' hours after midnight be on my next paycheck?' : '')); });
        if (supported) lines.push('', 'If a correction is needed, could you let me know how it will be paid?');
        lines.push('', 'Thank you,', '[your name]');
        return lines.join('\n');
      }
    }
    function firstPerson(t) { return t.replace(/where you recorded no break/g, 'where I didn\u2019t take a break').replace(/your note is right/g, 'my notes are right').replace(/Your note/g, 'My note').replace(/your notes/g, 'my notes').replace(/Your /g, 'My ').replace(/your /g, 'my ').replace(/ you /g, ' I '); }
    var lead = concl.type === 'supported' && live.length === 1 && concl.owedCents > 3 ? 'It might be this: ' + firstPerson(live[0].label).replace(/^./, function (c) { return c.toLowerCase(); }) + '.' : '';
    return requestRecords(ctx, o, known(ev.dailyPaid), lead);
  }

  root.ShiftProof = { investigate: investigate, _internal: { normalize: normalize, payFrom: payFrom, dayLabel: dayLabel, hrs: hrs, money: money, fmtTime: fmtTime } };
})(typeof window !== 'undefined' ? window : this);
