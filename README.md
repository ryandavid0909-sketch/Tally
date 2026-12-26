# Tally — Check your hourly paycheck

A paycheck checker for hourly workers. It compares the hours you recorded with one pay stub, day by day, and works out which missing minutes are worth asking payroll about, which ones your own evidence explains, and which ones are still unknown. Then it drafts a short, dated question you can edit and send yourself.

[Open Tally](https://ryandavid0909-sketch.github.io/Tally/) · [Run the browser checks](https://ryandavid0909-sketch.github.io/Tally/tests/) · [See all test results and limitations](tests/README.md)

It runs entirely in your browser. There's no account, nothing is uploaded, and refreshing the page clears everything.

Tally was first published as Missing Minutes.

![Example A after comparing the daily timecard: three 30-minute break deductions, and before you answer, each choice for Monday shows what it would change.](screenshots/ex-a-compare-1280.png)

## The $24.72 problem

Two fictional workers are paid $16.48 an hour. Both expected $346.08 for the week. Both stubs say $321.36. Same 90 minutes, same $24.72.

- **Example A** kept shift notes. When you compare the employer's daily timecard, the 90 minutes turn out to be three 30-minute break deductions, and the notes say the worker was short-staffed and didn't take those breaks. That's worth asking payroll about.
- **Example B** wrote down the posted schedule. The same comparison shows the same three short days, but the worker's clock screenshots show they left 30 minutes early each time. The clock records account for the full gap.

Subtracting gives both workers the same answer. Tally gets them to different ones, and it shows the reason for each. The landing page draws the week as 42 half hours. Three of them aren't on the stub. For Worker A they sit inside the shift, where the timecard deducted a break. Switch to Worker B and they move to the end of the shift, where the clock shows an early departure. Each one opens the record behind it and the date it adds to the draft message. Every figure on the page comes from the same engine.

- Example A: https://ryandavid0909-sketch.github.io/Tally/#a
- Example B: https://ryandavid0909-sketch.github.io/Tally/#b
- Your own paycheck: https://ryandavid0909-sketch.github.io/Tally/#me

## Screens

| | |
|---|---|
| ![The landing page: both fictional workers expected $346.08 and were paid $321.36. For Worker A, three lit half hours are deducted breaks the notes say were worked: $24.72 worth asking payroll about.](screenshots/home-1280.png) | ![Example A after all three days: $24.72 worth asking payroll about, with the dates it rests on.](screenshots/ex-a-all-1280.png) |
| ![Example B: the clock screenshots show the 90 minutes were scheduled, not worked, so there is nothing to ask payroll for.](screenshots/ex-b-all-1280.png) | ![Your own paycheck on a phone: the running summary of what you've entered, 1 h 30 min short of the stub.](screenshots/me-entry-390.png) ![The draft message to payroll on a phone: it asks about Monday and says you're not sure about Friday.](screenshots/me-message-390.png) |

## How the investigation works

1. **Compare totals.** Your recorded time is priced at your stub's rate, with federal weekly overtime counted per workweek, in whole cents and whole minutes.
2. **List what could explain the gap.** An automatic break deduction, a missed punch, rounding, a raise applied late, overtime averaged across two weeks, a shift split across pay periods, or times copied from a schedule rather than a clock.
3. **Ask for the record that narrows it down.** Usually that's the employer's daily timecard, because employers keep hours by day. After that, it asks one question per short day.
4. **Keep a ledger per shift.** Each short day is split into a break part and a time part, and every part is marked one of three ways:
   - **Supported**: your evidence gives a reason to ask payroll (for example, "the timecard deducted a break I worked through").
   - **Explained**: your own evidence accounts for it (you took the break, or you left early).
   - **Open**: nobody can tell yet. The app says what record would settle it.

Proof is treated as a bound unless it's exact. A clock punch sets a time. A text sent at 9:05 PM saying "just got off" only shows you had left by 9:05. When a result rests on your own account, such as "I worked through that break", the app says so, because payroll may have no record that confirms it.

### What would change this?

When a break question is open, each possible answer shows its result before you pick it. In the personal example (Dec 13–19, $18.60/hour, Friday uncertain):

| If you answer | Result |
|---|---|
| I worked through it | Ask about $18.60 (Mon, Fri) |
| I took the break | Ask about $9.30 (Mon) |
| Not sure | Ask about $9.30 (Mon); up to $9.30 still open |

The previews are not estimates. Each one runs the same engine on a copy of your answers, so it matches what you get when you choose. Nothing changes until you do.

### When the honest answer is "find out first"

- **Unknown workweek start.** Overtime depends on which day the workweek starts. If you don't know, the engine runs all seven start days. If they disagree, only the amount that holds under every start day counts as supported. Anything more is shown as an estimate for a named start day, and the draft asks payroll when the workweek starts.
- **No daily timecard.** The gap between your notes and the stub is shown as a difference in the records, not as an amount you can ask for, and the draft asks for the timecard.
- **Daylight saving.** An overnight shift across the clock change is flagged, because clock times can be an hour off.

## Architecture

- `engine.js`: a deterministic investigation engine in plain JavaScript (exported as `window.ShiftProof`, the project's working name). No randomness, no network, no AI. Same input, same output.
- `index.html`: the whole interface (landing page, both examples and the personal check), in one file with inline CSS. The Geist and Geist Mono typefaces are embedded in the file, so the page makes no external requests.
- `methods.html`: how it decides, what it does not do, and how it was tested.
- `SOURCES.md`: the federal rules the engine relies on, with links (29 CFR 778.104, 785.19, 785.48; DOL Fact Sheet #21).

There is no build step and no dependencies.

## Privacy

Paycheck details are sensitive. That's why everything runs in the page:
- no server, account, cookies, analytics or storage
- no network requests after the page loads
- the URL never contains your numbers

The payroll message is a draft that you copy and send yourself. The app never asks for your name, your employer's name or any documents.

## Testing

[Run all nine browser suites](https://ryandavid0909-sketch.github.io/Tally/tests/) or [inspect the scripts, results and known misses](tests/README.md).

- **Browser checks, 349 in nine suites.** These run in the real page and read what a worker sees.
  - 275 original checks cover the examples, personal entry, draft messages and responsive layouts.
  - 24 cover the commission check.
  - 50 cover evidence consistency: malformed money, matching totals with different sales, unknown payout timing, stale ticks, blank vs 0 breaks, and the no-records shortcut.
- **Commission logic checks, 58.** These run outside the browser, separately from the engine.
- **Generated combinations, 66,024.** Machine-generated inputs ([commission_combos.js](tests/commission_combos.js)): one to three sales, every timing, listed or not, complete or not, blank, $0, lower, matching and higher lines, earlier periods and overtime. They are checked against properties computed from the inputs, such as "every stated equality is true" and "unknown timing is never called early". [A mutation run](tests/commission_mutation.py) confirms that each property fails when a known defect is put back. These are not user tests.
- **Interaction checks, 16.** Keyboard navigation, reduced motion and browser history, run by hand-written scripts in a real browser.
- **Engine checks, 98.** These passed. The [engine replay](tests/run_engine.py) also runs schedule variants, two scoring rules on the same 7,220 synthetic cases, 1,000 later cases.
- On the same 7,220 inputs, agreement with the two internal keys was 88.4% and 93.7%. The rules differ on how much evidence is enough. The [full run](tests/results/engine.txt) includes partial and unresolved cases.

These are development tests with fictional records. We have not measured how often Tally helps workers make a better decision on real paychecks.

## Typeface

The page uses Geist and Geist Mono (latin subset), embedded in `index.html` and `methods.html` so the app needs no network. They are licensed under the SIL Open Font License 1.1; see `fonts/Geist-OFL.txt`. Earlier versions used Schibsted Grotesk, also under the OFL (`fonts/SchibstedGrotesk-OFL.txt`).

## Optional commission check

Some hourly jobs pay a small commission on sales. [The commission check](https://ryandavid0909-sketch.github.io/Tally/#commission) compares one commission line with the payouts you expect under your own plan, and says what to ask for. It is separate from the hourly engine and works in whole cents. It never adds or nets commission against hourly pay. It keeps a blank line distinct from $0. When payroll lists sales, it checks the sales one by one as well as the total. It names a sale as missing only when payroll has confirmed the list is complete and the listed sales add up to the line. A sale whose payout date you don't know is never treated as due now, due later or paid early. Amounts are accepted only in one documented format (see [tests/README.md](tests/README.md#money-input-format)). When overtime is involved, it leaves the whole-paycheck answer open, because commission can change the overtime rate (29 CFR 778.117–778.120). It does not decide what your plan entitles you to.

## Limitations

- The main check covers hourly gross pay only. It doesn't handle taxes, tips, salary or piece rate. Commission is limited to the optional one-line check above, which doesn't check overtime or the whole paycheck.
- Federal weekly overtime only. State daily-overtime, meal-break and rounding rules are not modeled.
- It never decides whether a law was broken. "Supported" means there's a reason to ask, not an amount legally owed.
- Daylight-saving shifts are flagged, not adjusted.
- No usability study with real workers has been run yet. A few hourly workers looked at it informally; that is not a study.

## Run it locally

Download or clone the repository and open `index.html`. It works straight from the file, offline.

## Credits and AI assistance

Built by Ryan for the Global FinTech Innovation Challenge 2026. I used Claude Code (Anthropic) for a large share of the design, implementation, tests and documentation. I used ChatGPT and Codex (OpenAI) for research, test design, debugging, interface review and independent audits. One of those audits found an overtime result that contradicted itself on screen, and it's fixed. The app itself calls no AI model at runtime. The examples are fictional.

## License

MIT. See [LICENSE](LICENSE).
