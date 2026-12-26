#!/usr/bin/env python3
"""Mutation run for tests/commission_combos.js.

Each mutant puts one known defect back into a temporary copy of commission.js. The generated combination
checks must fail on every mutant and pass on the real file; otherwise the checks are too weak to trust.
Run from the repository root:  python3 tests/commission_mutation.py
"""
import os, subprocess, sys, tempfile

JSC = os.environ.get('JSC', '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc')
SRC = open('commission.js', encoding='utf-8').read()
MUTANTS = {
    'says the line equals what is due now when an unknown-timing sale explains it':
        ("d.why = 'Your ' + C(L) + ' commission line matches the listed sales. You weren\\u2019t sure when '",
         "d.why = 'The ' + C(L) + ' line equals the ' + C(N) + ' you expect on this check. It also includes '"),
    'describes an unknown-timing sale as expected later':
        ("inc.push(j(r.paidUnknownLabels) + ', whose payout timing you weren\\u2019t sure about');",
         "inc.push(j(r.paidUnknownLabels) + ', which you expected later');"),
    'asks whether an unknown-timing sale was paid early':
        ("q.push('which pay period the ' + list(labels(paidUnk)) + ' commission on this check covers');",
         "q.push('whether the ' + list(labels(paidUnk)) + ' commission was paid early');"),
    'says nothing to ask while waiting for ticks':
        ("d.idle = 'Tick the sales on payroll\\u2019s list, or choose",
         "d.idle = 'Nothing to ask about this line. Tick the sales on payroll\\u2019s list, or choose"),
    'names a missing sale from an incomplete list':
        ("out.state = 'incomplete';", "out.state = 'incomplete'; out.named = labels(by('notListed'));"),
    'ignores listed sales that do not add up to the line':
        ("if (sl !== line) {", "if (false) {"),
    'asks about the wrong amount':
        ("out.askCents = sum(absent);", "out.askCents = sum(absent) + 1000;"),
}

def run(path):
    out = subprocess.run([JSC, 'tests/commission_combos.js', '--', path], capture_output=True, text=True).stdout
    return out.splitlines()[0] if out else '(no output)'

ok = True
real = run('commission.js')
print('real commission.js:', real)
ok &= 'every property held' in real
with tempfile.TemporaryDirectory() as d:
    for name, (a, b) in MUTANTS.items():
        if SRC.count(a) != 1:
            print('MUTANT NOT APPLIED (source changed):', name); ok = False; continue
        p = os.path.join(d, 'mutant.js'); open(p, 'w', encoding='utf-8').write(SRC.replace(a, b))
        res = run(p); caught = 'every property held' not in res
        ok &= caught
        print(('caught  ' if caught else 'MISSED  ') + name + ' -> ' + res.split(', ', 1)[-1][:110])
print('mutation run:', 'every mutant caught' if ok else 'FAILED')
sys.exit(0 if ok else 1)
