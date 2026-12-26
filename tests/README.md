# How to verify Tally

[Run the 275 browser checks](https://ryandavid0909-sketch.github.io/Tally/tests/) · [Try the two examples](https://ryandavid0909-sketch.github.io/Tally/) · [Read the engine results](results/engine.txt)

The records are fictional. These checks measure how Tally responds to specific inputs. No worker outcome, payroll correction or money recovered was measured. The project used AI assistance to build the engine, scenarios and scoring rules. The cases were used during development.

## Release evidence · December 26, 2026

The application files are from [9ec3a3f](https://github.com/ryandavid0909-sketch/Tally/commit/9ec3a3f). The browser transcripts below come from the Chrome release run before the repository rename. The engine results are a fresh replay on the same code. GitHub Pages builds deploy the site. They do not run these checks automatically.

| What ran | Observed result | Evidence |
|---|---:|---|
| Seven original UI suites | 275/275 | [Detailed Chrome run](results/browser.txt) |
| Commission check and worker cases (new suite, `ui/commission.html`) | 23/23 | Run from the test page |
| Evidence consistency (new suite, `ui/evidence.html`) | 32/32 | Regression checks for the Dec 26 review: malformed money, matching totals with different sales, stale sale ticks, blank vs 0 breaks. On the previous candidate (5c185a2) this suite gives 6 passed, 27 failed (one step throws, adding a failure) |
| Commission logic (`commission_checks.js`, run with `jsc tests/commission_checks.js -- commission.js`) | 57/57 | Separate from the 98 engine checks. Replaces the earlier 21; 34 fail on 5c185a2 |
| Keyboard, reduced motion, history, refresh, deep links and console | 16/16 | [Interaction log](results/interactions.txt) |
| Layout at 10 widths, both landing states and six other views | 0 collisions in 80 views | [Measurements](results/layout.txt) |
| Engine regressions and per-day break controls | 35 + 13 + 50 = 98/98 | [Replay](results/engine.txt) |
| Schedule-only trap | No false all-clear | [Test](adversarial_schedule.js) |
| Correctly paid schedule variants | 0/50 flagged short, all 50 unresolved | [Test](schedule_variants.js) |

The last two rows are separate from the 98. The schedule test also prints **0/50** for its original positive controls. The older script omits the per-day evidence Tally now asks for. [The per-day test](checks_perday.js) supplies those answers for the same underlying break cases and gets the correct amount in **50/50**. Withholding a conclusion alone cannot demonstrate that the engine detects actual discrepancies.

### Browser checks

Select **Run 330 checks** (275 original + 23 commission + 32 evidence) on the [test page](https://ryandavid0909-sketch.github.io/Tally/tests/) and keep the tab active. Each suite also runs separately.

| Suite | Checks |
|---|---:|
| [Paycheck walkthroughs](https://ryandavid0909-sketch.github.io/Tally/tests/ui/flows.html) | 46 |
| [Edge cases](https://ryandavid0909-sketch.github.io/Tally/tests/ui/edge.html) | 5 |
| [Personal entry and drafts](https://ryandavid0909-sketch.github.io/Tally/tests/ui/final.html) | 33 |
| [Overtime and evidence](https://ryandavid0909-sketch.github.io/Tally/tests/ui/release.html) | 51 |
| [Landing and navigation](https://ryandavid0909-sketch.github.io/Tally/tests/ui/home.html) | 32 |
| [Phone layout and focus](https://ryandavid0909-sketch.github.io/Tally/tests/ui/viewport.html) | 39 |
| [Half-hour strips, labels, motion states and layout](https://ryandavid0909-sketch.github.io/Tally/tests/ui/tally.html) | 69 |

The suites inspect status text and focus. They do not establish screen-reader usability. The responsive tests emulate viewport sizes. No physical device test is implied.

### Reproduce locally

From the repository root, use Python 3.9+ and a browser. Open http://127.0.0.1:8000/tests/ after starting the server.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

For the engine, install nothing if the macOS JavaScriptCore command-line shell is available at the path in [the runner](run_engine.py). Otherwise set JSC to a compatible JavaScriptCore executable with load, read and print. The replay checks regression totals and expected benchmark counts. It generates records in a temporary directory using the seeds in the runner. The published results used Python 3.9.6. A successful replay includes known misses.

```sh
python3 tests/run_engine.py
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

These are historical summaries outside the public replay. They are excluded from the 275 browser and 98 engine totals.

- In six model-written scenarios, Tally matched six actions, five amount bounds, six sets of dates and five requests for the next record. In three reserves it matched three actions and two amount bounds. The reserve keys were seen during development. Two upper bounds exceeded the scoring keys even though the supported amount was zero. A simple hours-times-rate rule matched one amount in each set. This comparison does not measure how a person would perform.
- An overnight case exposed a false all-clear when the overtime workweek was unknown. An early test supplied the correct action itself. The [release suite](ui/release.html) checks the rendered result, including how it changes when a start day is selected.
- An earlier 16-check comparison against the old form and five scripted walkthroughs used retired builds. They were software exercises. No human outcome is inferred.


## Money input format

Every money field (hourly rate, gross, take-home, and the commission page) accepts digits with an optional leading `$`, optional thousands commas in groups of three (`1,250.00`) and a period for cents. Rates may have up to four decimals; other amounts two. `10,00`, `1,2`, `1,,0`, `99.999`, `-5` and `(5)` are rejected with a message next to the field; they are never reinterpreted. Blank means not entered; `0` is an explicit zero.

## One changed step

In `ui/commission.html`, the step that edits the draft and then changes the membership's timing now also selects "No, just a total". With sale-level matching, an unconfirmed list asks for the full list whether the membership is due now or later, so the timing change alone no longer changes the draft. The assertions are unchanged.
