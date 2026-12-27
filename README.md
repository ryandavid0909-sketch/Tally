# Tally: check your hourly paycheck

Tally is a free paycheck checker for hourly workers. It compares the hours you recorded with one pay stub, day by day. Then it sorts the missing time three ways: what's worth asking payroll about, what your own records already explain, and what's still unknown. It drafts a short, dated question for you to edit and send yourself. It runs entirely in your browser.

**[Open Tally](https://ryandavid0909-sketch.github.io/Tally/)** · [Hourly example](https://ryandavid0909-sketch.github.io/Tally/#a) · [Commission example](https://ryandavid0909-sketch.github.io/Tally/#commission) · [How it works and its limits](https://ryandavid0909-sketch.github.io/Tally/methods.html) · [Run the tests in your browser](https://ryandavid0909-sketch.github.io/Tally/tests/)

![The Tally landing page. Two fictional workers expected $346.08 and were paid $321.36. For Worker A, three lit half hours are break deductions the shift notes say were worked: $24.72 worth asking payroll about.](screenshots/home-1280.png)

## Who it helps, and why a calculator isn't enough

Tally is for people paid by the hour: front desks, lifeguards, retail, food service. Some of them also earn small commissions on sales. A short paycheck is easy to spot. Knowing whether to question it is harder.

A calculator subtracts. Two workers who expected $346.08 and received $321.36 get the same answer from a calculator: $24.72 short. Their evidence can say different things.

- **Worker A** kept shift notes. The employer's timecard deducted three 30-minute breaks, and the notes say the worker was short-staffed and didn't take them. That's worth a question.
- **Worker B** copied the posted schedule. The clock screenshots show B left 30 minutes early on the same three days. The gap is explained, and there's nothing to ask.

The paychecks are the same, but the evidence is different, so the answers are different. Tally asks for the record that tells the two apart, and it only names an amount your evidence supports.

![Worker B on the same landing page: the same three half hours move to the end of each shift, where the clock shows an early exit. $0.00 to question.](screenshots/home-b-1280.png)

## Try it

1. **Hourly comparison.** Open [Worker A](https://ryandavid0909-sketch.github.io/Tally/#a) and choose **Compare timecard**. Answer only Monday ("I worked through it"). Tally now shows $8.24 supported and $16.48 still unresolved. The draft asks about Monday and asks for the break records for Wednesday and Friday. Every answer previews its result before you choose it.
2. **Commission comparison.** Open the [commission example](https://ryandavid0909-sketch.github.io/Tally/#commission), or use the "Earn commissions?" link on the landing page, and choose **Total matches, sales don't**. The worker expected $20.00 and received $20.00. Payroll's complete list includes a membership the worker expected on a later check and leaves out a paddle sale due on this one. The total matches, but the sales don't, so Tally drafts a question instead of an all-clear.
3. **Your own paycheck.** Open [Check my paycheck](https://ryandavid0909-sketch.github.io/Tally/#me). Enter the stub, then the shifts you worked. Nothing you type leaves the page.

| | |
|---|---|
| ![Worker A after confirming only Monday: Monday's $8.24 is supported, Wednesday and Friday are not settled, and each remaining answer shows its result before you choose.](screenshots/ex-a-partial-1280.png) | ![The commission example: the $20.00 line matches the listed total, but the complete list includes a membership expected later and leaves out a paddle sale expected now.](screenshots/commission-1280.png) |
| <img src="screenshots/message.png" width="360" alt="The draft message for Worker A: it asks about Monday's deduction and asks for the break records for Wednesday and Friday."> | <img src="screenshots/me-entry-390.png" width="300" alt="Your own paycheck on a phone: a fictional week entered, with a running summary 1 h 30 min short of the stub."> |

## How the reconciliation works

1. **Compare totals.** Your recorded time is priced at your stub's rate, with federal weekly overtime counted per workweek, in whole cents and whole minutes.
2. **List what could explain the gap.** The candidates are an automatic break deduction, a missed punch, rounding, a raise applied late, overtime averaged across two weeks, a shift split across pay periods, or times copied from a schedule instead of a clock.
3. **Ask for the record that narrows it down.** Usually that's the employer's daily timecard, because employers keep hours by day. After that, Tally asks one question per short day.
4. **Keep a ledger per shift.** Each short day is split into a break part and a time part, and every part is marked one of three ways:
   - **Supported**: your evidence gives a reason to ask payroll. For example, "the timecard deducted a break I worked through".
   - **Explained**: your own evidence accounts for it, because you took the break or left early.
   - **Open**: nobody can tell yet. Tally says which record would settle it.

Proof is treated as a bound unless it's exact. A clock punch sets a time. A text sent at 9:05 PM saying "just got off" only shows you had left by 9:05. When a result rests on your own account, such as "I worked through that break", Tally says so, because payroll may have no record that confirms it.

**When the honest answer is "find out first":**
- **Unknown workweek start.** Overtime depends on which day the workweek starts. If you don't know, the engine tries all seven start days. Only the amount that holds under every one of them counts as supported, and the draft asks payroll when the workweek starts.
- **No daily timecard.** The gap is shown as a difference in the records, not as an amount to ask for, and the draft asks for the timecard.
- **Daylight saving.** An overnight shift across the clock change is flagged.

**Commission.** The commission check compares one commission line with the payouts you expect under your own plan. It is separate from the hourly engine and works in whole cents.
- It never nets commission against hourly pay, and it keeps a blank line distinct from $0.
- When payroll lists sales, it checks them one by one as well as the total. It names a sale as missing only when payroll has confirmed the list is complete and the listed sales add up to the line.
- A sale whose payout date you don't know is never treated as due now, due later or paid early.
- When overtime might apply, it asks payroll whether it does, because commission can change the overtime rate (29 CFR 778.117–778.120).
- It does not decide what your plan entitles you to.

## Testing: how to reproduce it

Everything below runs on fictional records. Nothing needs to be installed except a browser, Python 3 and, for the command-line checks, the JavaScriptCore shell that ships with macOS (or any `jsc` with `load`, `read` and `print`). On a Mac, `jsc` is not on the PATH by default. Use the full path below, or set `JSC` to it.

**Run Tally locally:** open `index.html` directly, or serve the folder with `python3 -m http.server 8000 --bind 127.0.0.1` and open http://127.0.0.1:8000/. There is no build step.

**In your browser:** open the [test page](https://ryandavid0909-sketch.github.io/Tally/tests/), select the **Run** button and keep the tab active. Nine suites drive the real page through its own buttons and fields, and they read what a worker would see: the headline, the numbers, the draft message and the screen-reader status.

**From the repository root:**

```sh
python3 -m http.server 8000 --bind 127.0.0.1    # then open http://127.0.0.1:8000/tests/
python3 tests/run_engine.py                     # engine regressions and the seeded benchmark replay
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc
$JSC tests/commission_checks.js -- commission.js # commission logic
$JSC tests/commission_combos.js -- commission.js # generated commission combinations
python3 tests/commission_mutation.py            # proves the generated checks catch known defects
```

Each kind of evidence is counted separately. They are never added into one number.

| Kind of evidence | Where it runs | Final result |
|---|---|---|
| Browser checks, nine suites | Headless Chrome against the deployed site | 354/354 |
| Hourly engine regressions | JavaScriptCore, on the repository's `engine.js` | 103/103 |
| Commission logic regressions | JavaScriptCore, on `commission.js` | 58/58 |
| Generated commission combinations (machine-generated invariants, not user tests) | JavaScriptCore | 66,024, every property held |
| Mutation run: seven known defects put back into a copy of `commission.js` | Python + JavaScriptCore | 7/7 caught |
| Scripted keyboard, reduced-motion and history checks | Chrome, driven by a local development script that is not in this repository; the log is in release.txt | 16/16 |
| Seeded synthetic benchmark, 7,220 cases, two scoring keys | JavaScriptCore | 6,384 (88.4%) and 6,765 (93.7%) full matches |
| Later synthetic cases, written after fixes | JavaScriptCore | 625 of 1,000 full matches, 284 partial, 91 unresolved |

**How to read the benchmark.** A full match means Tally's answer agrees with an answer key the project wrote, including correctly holding back an amount. Two narrower counts are reported, and both were zero on these cases:
- A *false accusation* is an amount over $3 when the key says nothing is owed, an amount more than 5 cents above the key's, or a partial amount above the key's.
- A *false reassurance* is an amount of $3 or less when the key says more than $3 is owed. A case where Tally stayed unresolved is not counted as either.

These zeros apply only to these synthetic cases. They are not a guarantee about real paychecks. They also don't cover a separate miss: in **200** cases (original key) or **272** cases (stricter key), Tally gave an amount where the key expected it to hold back. Those cases are counted as misses in the full-match figures. [tests/README.md](tests/README.md#what-the-generated-cases-show) explains which cases they are.

The last full run is in [tests/results/release.txt](tests/results/release.txt), and [tests/README.md](tests/README.md) explains each suite, the scoring keys and the known misses.

**What these results establish:** on the inputs tested, the page shows the same numbers the engine computes, and every stated equality is numerically true. Tally doesn't call an amount supported without evidence, doesn't give an all-clear over conflicting records, and doesn't treat unknown commission timing as known. The checks also fail when known defects are put back.

**What they cannot establish:** how accurate Tally is on real payroll records, whether it helps workers make better decisions, or how much money anyone recovers. Every case is fictional, and most were written during development by the same project, with AI assistance. A few hourly workers have looked at Tally informally; that is not a study, and no worker outcome has been measured.

## Privacy architecture

Paycheck details are sensitive, so everything runs in the page.
- There's no server, account, cookies, analytics or storage. Refreshing clears everything.
- After the page loads, it makes no network requests. The fonts are embedded, and the only scripts are `engine.js` and `commission.js`, from the same origin.
- Your numbers never appear in the URL.
- The payroll message is a draft that you copy and send yourself. Tally never asks for your name, your employer's name or any documents.
- It also works offline: download the repository and open `index.html`.

## Architecture

- `engine.js`: a deterministic investigation engine in plain JavaScript, exported as `window.ShiftProof`, the project's working name. It uses no randomness, no network and no AI, so the same input always gives the same output.
- `commission.js`: the separate commission-line check (`window.TallyCommission`). The page, the sticky summary, the screen-reader status and the print view all read their sentences from one function, so they can't disagree.
- `index.html`: the whole interface in one file with inline CSS and embedded Geist and Geist Mono (SIL Open Font License; see `fonts/`).
- `methods.html`: how Tally decides, what it does not do, and how it was tested.
- `SOURCES.md`: the federal rules the engine relies on, with links.

There is no build step and no dependencies.

## Limitations

- The main check covers hourly gross pay only. It doesn't handle taxes, tips, salary or piece rate. Commission is limited to the one-line check above, which doesn't check overtime or the whole paycheck.
- Only federal weekly overtime is modeled. State daily-overtime, meal-break and rounding rules are not.
- It never decides whether a law was broken. "Supported" means there's a reason to ask, not an amount legally owed.
- Daylight-saving shifts are flagged, not adjusted.
- The responsive checks emulate screen sizes. No physical-device or screen-reader study has been run.

## Credits and AI assistance

Built by Ryan David for the Global FinTech Innovation Challenge 2026. I chose the problem and made the final decisions about what Tally should and shouldn't claim. I used Claude Code (Anthropic) for a large share of the design, implementation, tests and documentation. I used ChatGPT and Codex (OpenAI) for research, test design, debugging, interface review and independent audits. Those audits found real defects that are now fixed and covered by tests, including an overtime result that contradicted itself and a commission total that hid the wrong sales. The app itself calls no AI model at runtime. All examples are fictional.

Tally was first published as Missing Minutes.

## Sources and licensing

- **Rules:** the federal rules the engine relies on (29 CFR Part 778 overtime, 29 CFR 785 hours worked and rounding, and the DOL guidance it cites) are listed with links in [SOURCES.md](SOURCES.md).
- **Code:** MIT. See [LICENSE](LICENSE).
- **Fonts:** Geist and Geist Mono by Vercel, under the SIL Open Font License 1.1 ([fonts/Geist-OFL.txt](fonts/Geist-OFL.txt)), embedded in the page.
- **Dependencies:** none. There is no build step and no third-party script.
