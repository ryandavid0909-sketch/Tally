"""New error families for the v3 engine (written Dec 25 2026, after the v3 fixes; the same author wrote the engine,
so this is a development test, not an independent benchmark). Expected answers are computed here from the world
model only (worked minutes, paid minutes, rate), never by calling the engine.
Usage: python3 tests/benchmark/gen_v3.py SEED > tests/benchmark/newer/cases_SEED.json"""
import json, random, sys
from datetime import date, timedelta
SEED = int(sys.argv[1]); R = random.Random(SEED); N = 50; RATE = 1648
def hm(m): return "%02d:%02d" % ((m // 60) % 24, m % 60)
def gross(mins): return round(sum(mins) * RATE / 60)          # one week, under 40 h: no overtime in these families
def week(n, longs=False):
    start = date(2027, 1, 10); offs = sorted(R.sample(range(7), n)); out = []
    for o in offs:
        s = R.choice([9, 10, 12, 15, 16, 17]) * 60 + R.choice([0, 0, 15, 30])
        L = R.choice([300, 330, 360, 390, 420]) if longs else R.choice([240, 270, 300, 330, 360])
        out.append({"date": str(start + timedelta(days=o)), "in": s, "out": s + L, "brk": 0})
    return out
def worker(rec, src, per_src=None):
    return {"rate": RATE / 100, "workweekStart": 0, "period": {"start": "2027-01-10", "end": "2027-01-16"}, "recordSource": src,
            "shifts": [dict({"date": r["date"], "in": hm(r["in"]), "out": hm(r["out"]), "breakMin": r["brk"]}, **({"source": per_src[i]} if per_src else {})) for i, r in enumerate(rec)]}
def finish(fam, rec, actual, paid, src, oracle, cause, owed, per_src=None, ded=None):
    w = worker(rec, src, per_src); g = gross(paid)
    w["stub"] = {"regHours": round(sum(paid) / 60, 2), "otHours": 0, "gross": g / 100}
    oracle.setdefault("dailyPaid", ",".join("%.2f" % (p / 60) for p in paid))
    oracle.setdefault("deductions", ",".join(str(x) for x in (ded or [r["brk"] for r in rec])))
    oracle.setdefault("breakLine", "yes" if ded and any(d > r["brk"] for d, r in zip(ded, rec)) else "no")
    oracle.setdefault("rateLines", "$16.48"); oracle.setdefault("extraDay", "no")
    rec_min = [r["out"] - r["in"] - r["brk"] for r in rec]
    return {"worker": w, "oracle": oracle, "truth": {"family": fam, "cause": cause, "owed_cents": owed, "gap_vs_record": gross(rec_min) != g}}
def make(fam):
    if fam == "mixed_breaks":           # payroll auto-deducts 30 min on long no-break shifts; worker worked through some, took others
        sh = week(R.randint(3, 5), True); ded = [30] * len(sh); took = [R.choice(["worked", "took"]) for _ in sh]
        if len(set(took)) < 2: return None
        actual = [s["out"] - s["in"] - (30 if t == "took" else 0) for s, t in zip(sh, took)]; paid = [s["out"] - s["in"] - 30 for s in sh]
        o = {"took:%d" % i: t for i, t in enumerate(took)}
        return finish(fam, sh, actual, paid, R.choice(["clock", "memory"]), o, "autoBreak", gross(actual) - gross(paid), ded=ded)
    if fam == "legit_deduction":        # looks like an error: every deducted break was actually taken; worker forgot to log it
        sh = week(R.randint(3, 5), True); paid = [s["out"] - s["in"] - 30 for s in sh]
        o = {"took:%d" % i: "took" for i in range(len(sh))}
        return finish(fam, sh, paid, paid, R.choice(["clock", "memory"]), o, "none", 0, ded=[30] * len(sh))
    if fam == "unsure_breaks":          # deductions on every long shift; worker worked through all, but is unsure on one day
        sh = week(R.randint(3, 5), True); paid = [s["out"] - s["in"] - 30 for s in sh]; actual = [s["out"] - s["in"] for s in sh]
        o = {"took:%d" % i: "worked" for i in range(len(sh))}; o["took:%d" % R.randrange(len(sh))] = "unsure"
        return finish(fam, sh, actual, paid, "memory", o, "autoBreak", gross(actual) - gross(paid), ded=[30] * len(sh))
    if fam == "text_left_by":           # remembered a later clock-out; a "just got off" text 0-8 min after the real exit; payroll right
        sh = week(R.randint(3, 5)); i = R.randrange(len(sh)); early = R.choice([30, 45, 60])
        rec = [dict(s) for s in sh]; sh[i]["out"] -= early; paid = [s["out"] - s["in"] for s in sh]
        o = {"myEvidence:%d" % i: "unavailable", "proof:%d" % i: "start exact %s; end notAfter %s" % (hm(sh[i]["in"]), hm(sh[i]["out"] + R.randint(0, 8)))}
        return finish(fam, rec, paid, paid, "memory", o, "recordDiff", 0)
    if fam == "text_still_working":     # payroll cut 30-60 min (missed punch); worker has a "still here" text 5-20 min before the real exit
        sh = week(R.randint(3, 5)); i = R.randrange(len(sh)); cut = R.choice([30, 45, 60]); actual = [s["out"] - s["in"] for s in sh]
        paid = actual[:]; paid[i] -= cut; still = sh[i]["out"] - R.randint(5, 20)
        o = {"proof:%d" % i: "start exact %s; end notBefore %s" % (hm(sh[i]["in"]), hm(still))}
        return finish(fam, sh, actual, paid, "memory", o, "clockDiff", gross(actual) - gross(paid))
    if fam == "unknown_start_proof":    # only the clock-out is documented; start is unknown; payroll cut 30 min. Owed, but not establishable
        sh = week(R.randint(3, 5)); i = R.randrange(len(sh)); actual = [s["out"] - s["in"] for s in sh]; paid = actual[:]; paid[i] -= 30
        o = {"proof:%d" % i: "start unknown; end exact %s" % hm(sh[i]["out"])}
        c = finish(fam, sh, actual, paid, "memory", o, "clockDiff", None); return c
    if fam == "contradiction_then_short":   # schedule times; left 30 early on one day, AND payroll cut a further 30 that day; exact proof given
        sh = week(R.randint(3, 5)); i = R.randrange(len(sh)); rec = [dict(s) for s in sh]; sh[i]["out"] -= 30
        actual = [s["out"] - s["in"] for s in sh]; paid = actual[:]; paid[i] -= 30
        o = {"myEvidence:%d" % i: "contradicts", "correctedTimes:%d" % i: "%s-%s" % (hm(sh[i]["in"]), hm(sh[i]["out"]))}
        return finish(fam, rec, actual, paid, "schedule", o, "clockDiff", gross(actual) - gross(paid))
    if fam == "memory_jitter_plus_punch":   # remembered times are a few minutes off everywhere; one documented 60-min missed punch
        sh = week(R.randint(3, 5)); i = R.randrange(len(sh)); actual = [s["out"] - s["in"] for s in sh]; paid = actual[:]; paid[i] -= 60
        rec = [dict(s) for s in sh]
        for j, r in enumerate(rec):
            if j != i: r["out"] += R.choice([-4, -3, -2, 2, 3, 4])
        o = {"myEvidence:%d" % i: "confirms"}
        return finish(fam, rec, actual, paid, "memory", o, "clockDiff", gross(actual) - gross(paid))
    if fam == "mixed_sources_match":    # clock days, schedule days and an overnight shift; paid exactly right
        sh = week(R.randint(3, 4)); sh.append({"date": "2027-01-13" if all(s["date"] != "2027-01-13" for s in sh) else "2027-01-14", "in": 22 * 60, "out": 26 * 60, "brk": 0})
        sh.sort(key=lambda s: (s["date"], s["in"]))
        if len(set(s["date"] for s in sh)) < len(sh): return None
        paid = [s["out"] - s["in"] for s in sh]; srcs = [R.choice(["clock", "schedule", "memory"]) for _ in sh]
        return finish(fam, sh, paid, paid, "memory", {}, "none", 0, per_src=srcs)
    if fam == "unresolvable_memory":    # payroll cut 45 min on one day; worker's times are remembered; no proof exists. Correct: no determination
        sh = week(R.randint(3, 5)); i = R.randrange(len(sh)); actual = [s["out"] - s["in"] for s in sh]; paid = actual[:]; paid[i] -= 45
        return finish(fam, sh, actual, paid, "memory", {}, "clockDiff", None)
FAMS = ["mixed_breaks", "legit_deduction", "unsure_breaks", "text_left_by", "text_still_working", "unknown_start_proof",
        "contradiction_then_short", "memory_jitter_plus_punch", "mixed_sources_match", "unresolvable_memory"]
out = []
for f in FAMS:
    made = tries = 0
    while made < N and tries < N * 30:
        tries += 1; c = make(f)
        if c: c["id"] = "%s-%03d" % (f, made); out.append(c); made += 1
json.dump(out, sys.stdout, indent=0)
