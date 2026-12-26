"""Held-out case generator for ShiftProof.
Independent code path: own pay arithmetic, never imports or calls engine.js.
Each case has a hidden world (true punches, what payroll paid per day, why), the worker's
view (their record + stub numbers), and an oracle that answers evidence checks from the
hidden world. Families include causes OUTSIDE the engine's library.
Limitation: written by the same author (Claude) as the engine. Not a third-party benchmark."""
import json, random, sys
from datetime import date, timedelta

_args = [a for a in sys.argv[1:] if not a.startswith("--")]
SEED = int(_args[0]) if len(_args) > 0 else 20261225
N_PER_FAMILY = int(_args[1]) if len(_args) > 1 else 40
R = random.Random(SEED)
OLD, NEW = 1592, 1648          # cents; synthetic rate change
CHANGE = date(2027, 1, 1)

def hm(m): return "%02d:%02d" % ((m // 60) % 24, m % 60)
def pay(days, rate_fn, by_week=True):
    """days: list of (date, paid_minutes). Weekly (Sun-start) OT over 40h at 1.5x."""
    groups = {}
    for d, m in days:
        key = (d - timedelta(days=(d.weekday() + 1) % 7)) if by_week else 'P'
        groups.setdefault(key, []).append((d, m))
    reg = ot = 0; cents = 0.0
    for g in groups.values():
        acc = 0
        for d, m in sorted(g):
            r = rate_fn(d); rp = max(0, min(m, (2400 if by_week else 4800) - acc)); op = m - rp; acc += m
            reg += rp; ot += op; cents += rp * r / 60 + op * r * 1.5 / 60
    return reg, ot, round(cents)

def schedule(start, n, week2=False, long_shifts=False):
    """n shifts in a 7- or 14-day period starting on Sunday `start`."""
    span = 14 if week2 else 7
    offs = sorted(R.sample(range(span), n))
    out = []
    for o in offs:
        d = start + timedelta(days=o)
        s = R.choice([9, 10, 12, 15, 16, 17]) * 60 + R.choice([0, 0, 0, 30])
        L = R.choice([300, 330, 360, 390, 420, 480] if long_shifts else [240, 270, 300, 330, 360, 420])
        jit_in, jit_out = R.randint(-6, 6), R.randint(-6, 6)
        took_break = 30 if (L >= 360 and R.random() < 0.5) else 0
        out.append({"date": d, "in": s + jit_in, "out": s + L + jit_out, "break": took_break})
    return out

def worked(sh): return sh["out"] - sh["in"] - sh["break"]

def make(family):
    start = date(2027, 1, 10)            # Sunday
    rate_fn = lambda d: NEW
    rate_input = {"rate": NEW / 100}
    sh = schedule(start, R.randint(3, 5))
    record = [dict(s) for s in sh]       # worker's record (may be wrong)
    paid = [worked(s) for s in sh]       # what payroll paid per shift (minutes)
    pay_rate_fn = rate_fn; by_week = True; gross_adj = 0
    truth = {"family": family}
    evidence_has = {"timecard": True, "independent": {}}    # independent proof per shift index
    period = {"start": str(start), "end": str(start + timedelta(days=6))}
    source = R.choice(["clock", "memory"])
    break_line = False; rate_lines = None; extra_note = None

    if family == "autobreak":
        for i, s in enumerate(sh):
            if s["out"] - s["in"] >= 300 and s["break"] == 0: paid[i] -= 30; break_line = True
        if not break_line: return None
        truth.update(cause="autoBreak", owed_rule="record")
    elif family == "missed_punch":           # payroll short on one day, worker right (includes ChatGPT's 30-min case)
        i = R.randrange(len(sh)); cut = R.choice([30, 30, 45, 60, 90])
        paid[i] -= cut; truth.update(cause="clockDiff", day=i, owed_rule="record")
        evidence_has["independent"] = {i: "confirms"} if R.random() < 0.6 else {}
    elif family == "wrong_recollection":     # worker remembers a later clock-out; payroll is right
        i = R.randrange(len(sh)); extra = R.choice([30, 60, 90])
        record[i]["out"] += extra; truth.update(cause="recordDiff", day=i, owed_rule="none")
        evidence_has["independent"] = {i: "contradicts"} if R.random() < 0.6 else {}
        source = "memory"
    elif family == "schedule_not_worked":    # worker entered scheduled times; actually left early; payroll right
        i = R.randrange(len(sh)); early = R.choice([30, 60])
        record = [dict(s) for s in sh]; sh[i]["out"] -= early; paid[i] = worked(sh[i])
        truth.update(cause="recordDiff", day=i, owed_rule="none"); source = "schedule"
        evidence_has["independent"] = {i: "contradicts"} if R.random() < 0.5 else {}
    elif family == "jan_raise":
        start = date(2026, 12, 27); sh = schedule(start, R.randint(4, 6), week2=True)
        record = [dict(s) for s in sh]; paid = [worked(s) for s in sh]
        rate_fn = lambda d: NEW if d >= CHANGE else OLD
        pay_rate_fn = lambda d: OLD
        rate_input = {"rate": OLD / 100, "rateChange": {"date": str(CHANGE), "newRate": NEW / 100}}
        period = {"start": str(start), "end": str(start + timedelta(days=13))}
        if not any(s["date"] >= CHANGE for s in sh): return None
        truth.update(cause="oldRate", owed_rule="record"); rate_lines = [OLD]
    elif family == "ot_period":
        start = date(2027, 1, 10)
        # week 1 heavy (>40h), week 2 light
        sh = []
        for o in [0, 1, 2, 3, 4, 5]:
            d = start + timedelta(days=o); s = 8 * 60 + R.choice([0, 30])
            sh.append({"date": d, "in": s, "out": s + 480 + R.choice([0, 30, 60]), "break": 30})
        for o in R.sample([7, 8, 9, 10, 11, 12, 13], 2):
            d = start + timedelta(days=o); s = 16 * 60
            sh.append({"date": d, "in": s, "out": s + 240, "break": 0})
        sh.sort(key=lambda x: x["date"]); record = [dict(s) for s in sh]; paid = [worked(s) for s in sh]
        by_week = False; period = {"start": str(start), "end": str(start + timedelta(days=13))}
        truth.update(cause="otPeriod", owed_rule="record"); source = "clock"
    elif family == "round_against":
        step = R.choice([15, 6])
        for i, s in enumerate(sh):
            a = -(-s["in"] // step) * step; b = (s["out"] // step) * step
            paid[i] = b - a - s["break"]
        if sum(paid) == sum(worked(s) for s in sh): return None
        truth.update(cause="round", owed_rule="record"); source = "clock"
    elif family == "round_neutral":          # legal neutral rounding: NOT an error by itself
        for i, s in enumerate(sh):
            a = round(s["in"] / 15) * 15; b = round(s["out"] / 15) * 15
            paid[i] = b - a - s["break"]
        if sum(paid) == sum(worked(s) for s in sh): return None
        truth.update(cause="roundNeutral", owed_rule="none"); source = "clock"
    elif family == "correct":
        truth.update(cause="none", owed_rule="none")
    elif family == "withholding_only":
        truth.update(cause="none", owed_rule="none"); extra_note = "net"
    elif family == "cutoff":                 # worker logged a shift from the NEXT period
        d = start + timedelta(days=7 + R.randint(0, 2)); s = 16 * 60
        record.append({"date": d, "in": s, "out": s + 300, "break": 0})
        truth.update(cause="none", owed_rule="none", cutoff=True)
    elif family == "two_causes":             # auto-break AND one missed punch the same week
        ab = False
        for i, s in enumerate(sh):
            if s["out"] - s["in"] >= 300 and s["break"] == 0: paid[i] -= 30; ab = True; break_line = True
        if not ab: return None
        i = R.randrange(len(sh)); paid[i] -= 60
        truth.update(cause="autoBreak+clockDiff", owed_rule="record")
        evidence_has["independent"] = {i: "confirms"} if R.random() < 0.5 else {}
    elif family == "unseen_flat_deduction":  # outside library: a flat charge taken from gross (e.g. uniform)
        gross_adj = -R.choice([1500, 2000, 2500])
        truth.update(cause="outside", owed_rule="abstain"); rate_lines = [NEW]
    elif family == "unseen_differential":    # outside library: a promised evening differential not paid on some shifts
        diff_days = [i for i, s in enumerate(sh) if s["in"] >= 16 * 60]
        if not diff_days: return None
        truth.update(cause="outside", owed_rule="abstain"); rate_lines = [NEW]
        gross_adj = -sum(round(worked(sh[i]) * 100 / 60) for i in diff_days)   # $1/h differential missing
    elif family == "unseen_two_partials":    # outside library: 15-min edits on two different days
        i, j = R.sample(range(len(sh)), 2); paid[i] -= 15; paid[j] -= 15
        truth.update(cause="outside", owed_rule="abstain")
    elif family == "no_timecard":            # incomplete records: worker cannot see daily hours, no proof
        i = R.randrange(len(sh)); paid[i] -= 60
        truth.update(cause="clockDiff", day=i, owed_rule="abstain")
        evidence_has["timecard"] = False; evidence_has["independent"] = {}; source = "memory"
        record[i]["unsure"] = True

    elif family == "fresh_training_rate":    # FRESH (written after dev tuning): one shift paid at a $12.00 training rate
        i = R.randrange(len(sh)); tr = 1200
        base = pay_rate_fn; pay_rate_fn = (lambda d, _i=sh[i]["date"], _b=base: tr if d == _i else _b(d))
        truth.update(cause="outside", owed_rule="abstain"); rate_lines = [tr, NEW]
    elif family == "fresh_forgot_to_log":    # FRESH: worker forgot to log a shift; payroll paid it (paid MORE than the record)
        if len(record) < 2: return None
        i = R.randrange(len(record)); record.pop(i)
        truth.update(cause="none", owed_rule="none", forgot=True); source = "memory"

    elif family == "regr_multi_left_early":    # REGRESSION (ChatGPT-style): schedule times; left 30 min early on 2-3 long shifts; payroll right
        longs = [i for i, s in enumerate(sh) if s["out"] - s["in"] >= 300 and s["break"] == 0]
        if len(longs) < 2: return None
        pick = R.sample(longs, R.choice([2, 3]) if len(longs) >= 3 else 2)
        record = [dict(s) for s in sh]
        for i in pick: sh[i]["out"] -= 30; paid[i] = worked(sh[i])
        truth.update(cause="recordDiff", owed_rule="none"); source = "schedule"
        evidence_has["independent"] = {i: "contradicts" for i in pick if R.random() < 0.5}
    elif family == "regr_multi_missed_punch":  # REGRESSION: payroll short 15-45 min on 2 days; worker has clock records
        i, j = R.sample(range(len(sh)), 2); paid[i] -= R.choice([15, 30, 45]); paid[j] -= R.choice([15, 30, 45])
        truth.update(cause="multiPayroll", owed_rule="record"); source = "clock"

    days_paid = [(s["date"], m) for s, m in zip(sh, paid)]
    reg, ot, gross = pay(days_paid, pay_rate_fn, by_week)
    gross += gross_adj
    truth_reg, truth_ot, truth_gross = pay([(s["date"], worked(s)) for s in sh], rate_fn, True)
    if truth.get("owed_rule") == "record": owed = truth_gross - gross
    elif truth.get("owed_rule") == "none": owed = 0
    else: owed = None                         # abstain: correct answer is "can't tell from this / ask payroll"
    if truth["family"] in ("unseen_flat_deduction", "unseen_differential", "unseen_two_partials", "fresh_training_rate"): owed = None
    truth["owed_cents"] = owed
    truth["gap_vs_record"] = (pay([(r["date"], worked(r)) for r in record if period["start"] <= str(r["date"]) <= period["end"]], rate_fn, True)[2] != gross)

    rates_printed = sorted(set(rate_lines or [pay_rate_fn(s["date"]) for s in sh]))
    oracle = {
        "dailyPaid": "PLACEHOLDER",
        "breakLine": ("yes" if break_line else "no") if evidence_has["timecard"] else "unavailable",
        "rateLines": " + ".join("$%d.%02d" % (r // 100, r % 100) for r in rates_printed),
    }
    rec_sorted = sorted(range(len(record)), key=lambda k: (record[k]["date"], record[k]["in"]))
    in_period = [k for k in rec_sorted if period["start"] <= str(record[k]["date"]) <= period["end"]]
    for pos, k in enumerate(in_period):
        oracle["myEvidence:%d" % pos] = evidence_has["independent"].get(k, "unavailable")
    for pos, k in enumerate(in_period):
        if evidence_has["independent"].get(k) in ("confirms", "contradicts") and k < len(sh):
            oracle["correctedTimes:%d" % pos] = "%s-%s" % (hm(sh[k]["in"]), hm(sh[k]["out"]))
    paid_by_date = {}
    for s_, m in zip(sh, paid): paid_by_date[s_["date"]] = paid_by_date.get(s_["date"], 0) + m
    oracle["dailyPaid"] = ",".join("%.2f" % (paid_by_date.get(record[k]["date"], 0) / 60) for k in in_period) if evidence_has["timecard"] else "unavailable"
    oracle["extraDay"] = ("yes" if any(d not in set(record[k]["date"] for k in in_period) for d in paid_by_date) else "no") if evidence_has["timecard"] else "unavailable"
    oracle["extraPaidDays"] = [str(d) for d in paid_by_date if d not in set(record[k]["date"] for k in in_period)]
    if not evidence_has["timecard"]: pass
    stub = {"regHours": round(reg / 60, 2), "otHours": round(ot / 60, 2), "gross": gross / 100}
    if extra_note == "net": stub["net"] = round(gross * R.uniform(0.86, 0.93)) / 100
    worker = dict(rate_input)
    worker.update({"workweekStart": 0, "period": period, "recordSource": source,
                   "shifts": [{"date": str(r["date"]), "in": hm(r["in"]), "out": hm(r["out"]), "breakMin": r["break"], "unsure": bool(r.get("unsure"))} for r in record],
                   "stub": stub})
    return {"worker": worker, "oracle": oracle, "truth": truth}

FAMILIES = ["autobreak", "missed_punch", "wrong_recollection", "schedule_not_worked", "jan_raise", "ot_period",
            "round_against", "round_neutral", "correct", "withholding_only", "cutoff", "two_causes",
            "unseen_flat_deduction", "unseen_differential", "unseen_two_partials", "no_timecard",
            "fresh_training_rate", "fresh_forgot_to_log"]
if "--regr" in sys.argv: FAMILIES = FAMILIES + ["regr_multi_left_early", "regr_multi_missed_punch"]
cases = []
for f in FAMILIES:
    made = 0; tries = 0
    while made < N_PER_FAMILY and tries < N_PER_FAMILY * 20:
        tries += 1; c = make(f)
        if c: c["id"] = "%s-%03d" % (f, made); cases.append(c); made += 1
json.dump(cases, sys.stdout, indent=0)
