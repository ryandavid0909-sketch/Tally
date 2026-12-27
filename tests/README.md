# How to verify Tally

[Run the 354 browser checks](https://ryandavid0909-sketch.github.io/Tally/tests/) · [Try the two examples](https://ryandavid0909-sketch.github.io/Tally/) · [Read the engine results](results/engine.txt) · [Final release run](results/release.txt)

The records are fictional. These checks measure how Tally responds to specific inputs. No worker outcome, payroll correction or money recovered was measured. The project used AI assistance to build the engine, scenarios, tests and scoring rules. The cases were used during development.

## Kinds of evidence

| Kind | What it is | Count |
|---|---|---:|
| Browser checks | Scripts that drive the real page through its own buttons and fields and read what a worker sees | 354 in nine suites |
| Hourly engine regressions | Fixed inputs with expected engine results, run outside the browser | 103 |
| Commission logic regressions | Fixed inputs with expected results for `commission.js` | 58 |
| Generated combinations | Machine-generated commission inputs checked against properties computed from the inputs; not user tests | 66,024 |
| Mutation run | Seven known defects put back into a copy of `commission.js`; the generated checks must catch each one | 7 of 7 caught |
| Historical synthetic benchmark | Seeded generated hourly cases scored against two answer keys | 7,220 + 1,000 |
| Manual browser interactions | Keyboard, reduced motion, history, refresh and deep links, driven in a real browser by a local development script (not in this repository; results in results/release.txt) | 16 |
| Human feedback | A few hourly workers looked at it informally. No study was run | none measured |

## Release evidence · production

The final run against the live site and a fresh clone of this repository is in [results/release.txt](results/release.txt). The engine (`engine.js`) changed in the final release only in what it says: plain wording for an open range, an overtime question in the records request, no draft when nothing points to an underpayment, and the product name. The engine replay was rerun on that release, and its benchmark counts are unchanged. The transcripts in `results/browser.txt`, `results/interactions.txt` and `results/layout.txt` are the **historical** run on 9ec3a3f, before the commission check, and are kept as they were. GitHub Pages builds deploy the site. They do not run these checks automatically.

| What ran | Observed result | Evidence |
|---|---:|---|
| Seven original browser suites | 275/275 | [Final run](results/release.txt); historical run on 9ec3a3f: [browser.txt](results/browser.txt) |
| Commission check (`ui/commission.html`) | 24/24 | [Final run](results/release.txt) |
| Evidence consistency (`ui/evidence.html`) | 55/55 | Regression checks for the Dec 26 and 27 reviews: explicit direction in the running summary, plain explanation counts, no old product name, no draft after an overpayment, malformed money, matching totals with different sales, unknown payout timing, stale ticks, waiting states, blank vs 0 breaks, the no-records shortcut. Each commission check here failed on an earlier candidate before its fix |
| Commission logic (`jsc tests/commission_checks.js -- commission.js`) | 58/58 | Separate from the 103 engine checks |
| Generated combinations (`jsc tests/commission_combos.js -- commission.js`) | 66,024, every property held | Properties: stated equalities are true; unknown timing stays unknown; no missing sale from an incomplete list; no all-clear over conflicting or unfinished records; no unsupported amount in the draft; the amount to ask about is what is due now minus the line; waiting is not reassurance |
| Mutation run (`python3 tests/commission_mutation.py`) | 7/7 defects caught | The generated checks fail on each known defect and pass on the real file |
| Keyboard, reduced motion, history, refresh, deep links and console | 16/16 | [Final run](results/release.txt) |
| Engine regressions and per-day break controls | 35 + 18 + 50 = 103/103 | [Replay](results/engine.txt) |
| Schedule-only trap | No false all-clear | [Test](adversarial_schedule.js) |
| Correctly paid schedule variants | 0/50 flagged short, all 50 unresolved | [Test](schedule_variants.js) |

The last two rows are separate from the 103. The schedule test also prints **0/50** for its original positive controls. The older script omits the per-day evidence Tally now asks for. [The per-day test](checks_perday.js) supplies those answers for the same underlying break cases and gets the correct amount in **50/50**. Withholding a conclusion alone cannot demonstrate that the engine detects actual discrepancies.

### Browser checks

Select **Run 354 checks** on the [test page](https://ryandavid0909-sketch.github.io/Tally/tests/) and keep the tab active. Each suite also runs separately.

| Suite | Checks |
|---|---:|
| [Paycheck walkthroughs](https://ryandavid0909-sketch.github.io/Tally/tests/ui/flows.html) | 46 |
| [Edge cases](https://ryandavid0909-sketch.github.io/Tally/tests/ui/edge.html) | 5 |
| [Personal entry and drafts](https://ryandavid0909-sketch.github.io/Tally/tests/ui/final.html) | 33 |
| [Overtime and evidence](https://ryandavid0909-sketch.github.io/Tally/tests/ui/release.html) | 51 |
| [Landing and navigation](https://ryandavid0909-sketch.github.io/Tally/tests/ui/home.html) | 32 |
| [Phone layout and focus](https://ryandavid0909-sketch.github.io/Tally/tests/ui/viewport.html) | 39 |
| [Half-hour strips, labels, motion states and layout](https://ryandavid0909-sketch.github.io/Tally/tests/ui/tally.html) | 69 |
| [Commission check and worker cases](https://ryandavid0909-sketch.github.io/Tally/tests/ui/commission.html) | 24 |
| [Evidence consistency](https://ryandavid0909-sketch.github.io/Tally/tests/ui/evidence.html) | 55 |

The suites inspect status text and focus. They do not establish screen-reader usability. The responsive tests emulate viewport sizes. No physical device test is implied. Most browser checks set field values from the script and fire the same input events a keystroke would; the commission defects were also reproduced and re-checked by typing into a real browser.

### Reproduce locally

From the repository root, use Python 3.9+ and a browser. Open http://127.0.0.1:8000/tests/ after starting the server.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

For the engine, install nothing if the macOS JavaScriptCore command-line shell is available at the path in [the runner](run_engine.py). Otherwise set JSC to a compatible JavaScriptCore executable with load, read and print. The replay checks regression totals and expected benchmark counts. It generates records in a temporary directory using the seeds in the runner. The published results used Python 3.9.6. A successful replay includes known misses.

```sh
python3 tests/run_engine.py
```

The commission checks use the same JavaScriptCore shell:

```sh
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
$JSC tests/commission_checks.js -- commission.js
$JSC tests/commission_combos.js -- commission.js
python3 tests/commission_mutation.py
```

## What the generated cases show

[Eight seeded batches](benchmark/heldout_gen.py) contain 7,220 cases across 20 families. The [scorer](benchmark/harness.js) supplies scripted replies, including per-day break evidence, for up to eight questions. Each key scores the same runs. Matching a key includes correctly withholding judgment. The amount checks use tolerances of a few cents. These percentages describe agreement with the project's scoring rules.

| Scoring rule | Full matches | Amount given when the key expected abstention |
|---|---:|---:|
| Original | 6,384/7,220 (88.4%) | 200 |
| Require separate evidence in additional clock and record conflicts | 6,765/7,220 (93.7%) | 272 |

In 200 cases the worker's clock record differed by 15 minutes on each of two days. The stricter key also flags 72 missed punches. The second key accepts more unresolved answers in other cases. The historical log field `wrongCause` counts events, including both abstention and cause disagreements for a single case. The 400 and 472 events are not counts of distinct cases. In particular, a zero in the separate false-accusation column does not mean every amount was justified.

[Two later batches](benchmark/gen_v3.py) contain 1,000 cases written after fixes. Of these, 625 fully matched, 284 were partial, and 91 remained unresolved. Continuing break questions with a 40-step limit produced the same totals. The release audit compared each regenerated worker input, evidence record and answer key with its archived counterpart. All matched.

### Additional development runs

These are historical summaries outside the public replay. They are excluded from the browser and engine totals above.

- In six model-written scenarios, Tally matched six actions, five amount bounds, six sets of dates and five requests for the next record. In three reserves it matched three actions and two amount bounds. The reserve keys were seen during development. Two upper bounds exceeded the scoring keys even though the supported amount was zero. A simple hours-times-rate rule matched one amount in each set. This comparison does not measure how a person would perform.
- An overnight case exposed a false all-clear when the overtime workweek was unknown. An early test supplied the correct action itself. The [release suite](ui/release.html) checks the rendered result, including how it changes when a start day is selected.
- An earlier 16-check comparison against the old form and five scripted walkthroughs used retired builds. They were software exercises. No human outcome is inferred.


## Money input format

Every money field (hourly rate, gross, take-home, and the commission page) accepts digits with an optional leading `$`, optional thousands commas in groups of three (`1,250.00`) and a period for cents. Rates may have up to four decimals; other amounts two. `10,00`, `1,2`, `1,,0`, `99.999`, `-5` and `(5)` are rejected with a message next to the field; they are never reinterpreted. Blank means not entered; `0` is an explicit zero.

## One changed step

In `ui/commission.html`, the step that edits the draft and then changes the membership's timing now also selects "No, just a total". With sale-level matching, an unconfirmed list asks for the full list whether the membership is due now or later, so the timing change alone no longer changes the draft. The assertions are unchanged.
