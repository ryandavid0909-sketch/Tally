"""Run Tally's assertions and replay both historical scoring rules on generated inputs."""
from collections import Counter
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile

os.chdir(Path(__file__).resolve().parents[1])
JSC = os.getenv('JSC', '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc')
BENCH = Path('tests/benchmark')

def run(*args):
    return subprocess.check_output(args, text=True).strip()

def require(condition, label):
    if not condition:
        sys.exit('Unexpected result: ' + label)

def regressions():
    for suite, expected in [('regress_v3', '35 passed, 0 failed'),
                            ('regress_final', '18 passed, 0 failed'),
                            ('checks_perday', 'positive amount: 50/50'),
                            ('adversarial_schedule', 'OK (no reassurance)'),
                            ('schedule_variants', 'variants flagged short: 0/50')]:
        output = run(JSC, 'tests/'+suite+'.js', '--', 'engine.js')
        print("\n".join(line.rstrip() for line in output.splitlines()[:4]))
        require(expected in output and 'FAIL ' not in output, suite)

def evaluate(group, inputs, flags, expected):
    print("\n", (group+" "+flags).rstrip())
    totals = Counter()
    for path in inputs:
        raw = run(JSC, BENCH/'harness.js', '--', path, 'engine=engine.js', *flags.split())
        row, = [json.loads(s[5:]) for s in raw.splitlines() if s.startswith('JSON ')]
        require(row['n'] == len(json.loads(path.read_text())), path.name)
        print(path.name, json.dumps(row))
        totals.update({k:v for k,v in row.items() if k != 'meanChecks'})
    print('TOTAL', json.dumps(dict(totals)))
    for key, value in expected.items():
        require(totals[key] == value, f'{group} {flags} {key}')

def generate(folder, script, seed, *options):
    path = folder / (str(seed)+".json")
    path.write_text(run(sys.executable, BENCH/script, str(seed), *options))
    return path

if __name__ == "__main__":
    regressions()
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        pooled = [generate(folder, "heldout_gen.py", 20261225, "40")]
        for seed in [31337, 55021, 7741, 8080, 99173]:
            pooled.append(generate(folder, "heldout_gen.py", seed, "50"))
        for seed in [46613, 70301]:
            pooled.append(generate(folder, "heldout_gen.py", seed, "50", "--regr"))
        evaluate("pooled", pooled, "perday", dict(n=7220, correct=6384))
        evaluate("pooled", pooled, "perday r2", dict(n=7220, correct=6765))
        newer = [generate(folder, "gen_v3.py", seed) for seed in [20261226, 4242]]
        evaluate("newer", newer, "", dict(n=1000, correct=625, partial=284, safeUnresolved=91))
    print("\nReplay complete. These are synthetic tests. See tests/README.md for limitations.")
