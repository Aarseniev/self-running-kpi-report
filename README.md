# Self-running KPI report for Google Sheets and Excel

Paste your sales export. The spreadsheet cleans the rows, draws a one-page report and says what changed. In Google Sheets it also mails the PDF on the first of the month.

**[Try it with messy data](https://aarseniev.github.io/self-running-kpi-report/)** (runs in your browser)

![You paste an export, the report appears, bad lines are listed, Claude writes a comment, the month is locked and the PDF is mailed](site/assets/demo.gif)

The shop in the examples, Quillbrook Tea, is made up. So are its orders and customers.

## What it does

1. **Cleans** what you paste: `03/11/2026`, `Nov 3, 2026` and `3.11.26`, `£1,234.50` and `1.234,50 €`, other column names, total lines in between, double rows.
2. **Lists every line it could not use**, with the reason. Nothing disappears silently.
3. **Calculates** revenue, orders, average order, refunds, gross margin, new customers, channels and products, and compares them with the month before and your target.
4. **Writes a short comment.** Claude gets only the totals. Code checks every number and direction in its text. If something is wrong twice, or Claude does not answer, ready-made sentences are used.
5. **Locks a month.** Its clean rows go to an archive. Later edits in the raw data do not change the report. They are listed as a problem.
6. **Sends the PDF** once a month. If the export is missing, the owner gets a reminder on the 1st, 3rd and 7th.

```mermaid
flowchart LR
  A[Your export] -->|paste| B[Raw data]
  B --> C{Clean}
  C -->|bad lines| P[Problems]
  C -->|good rows| N[Months]
  K[(Archive of locked months)] --> N
  N --> R[Report page]
  N -->|totals only| L[Claude]
  L -->|numbers checked| R
  R -->|PDF on the 1st| M[E-mail]
  N -->|lock| K
```

| | Google Sheets | Excel for Windows |
|---|---|---|
| Cleaning | Apps Script | Power Query |
| Lock the month | menu, or by itself after sending | button |
| PDF by mail | by itself on the 1st | button, you press Send in Outlook |
| Comment | Claude, checked | ready-made sentences |

Excel has no Claude comment on purpose. Anyone who gets the file could read a key that is stored in it.

## Results

Measured on 20 December 2026. The test set has six exports in different styles ([`evals/set`](evals/set)), 2,457 lines in all. I made it myself together with the rules, so your own export may still show something new.

| What | Result | How |
|---|---|---|
| Good lines read correctly | 2,301 of 2,301 | `node evals/clean.mjs` compares every field with the known answer |
| Bad lines found | 134 of 134 | the same run |
| Total, empty and header lines left out | 22 of 22 | the same run |
| Excel gives the same rows and problems | 2,301 of 2,301 and 134 of 134 | `python tests/check_excel.py` runs the workbook in real Excel |
| One update in Excel | 3 to 10 seconds | the same run, about 400 lines each, on a Windows 11 PC |
| Claude comments that passed the check at the first try | 40 of 40 | `node evals/comment.mjs`, pairs of months with random sales |
| Time and price of a comment | typically 2.8 s, longest 4.9 s, about $0.0004 | the same run, Claude Haiku 5.5 |

The check compares numbers and directions. It does not judge every word, for example "the biggest source of the increase". Read the comment before you forward it.

**Not tested yet:** a live Google account. The Apps Script runs in the tests against stand-ins for Google's services. Outlook mail from Excel was not tested either.

## Set up Google Sheets in 15 minutes

1. Make a new Google spreadsheet. In **File, Settings** choose your time zone.
2. Open **Extensions, Apps Script**. Put the text of [`sheets/Logic.gs`](sheets/Logic.gs) into a script file named `Logic` and [`sheets/Code.gs`](sheets/Code.gs) into one named `Code`.
3. In **Project Settings** tick *Show "appsscript.json"*. Replace the content of that file with [`sheets/appsscript.json`](sheets/appsscript.json). Save.
4. Reload the spreadsheet. A menu **KPI report** appears. Choose **Set up** and allow the access. Google shows a warning, because this is your own script and not a checked app.
5. Fill in the tab **Settings**: company, who gets the report, currency, target.
6. Paste your export into **Raw data**, with its column names. Choose **KPI report, Update the report**.
7. Optional: for the Claude comment, make a key in the [Claude Console](https://platform.claude.com/) and save it in Apps Script under **Project Settings, Script properties** as `CLAUDE_KEY`. Do not write it into a cell.

Your export needs the columns date, order number, quantity and price. Channel, product, customer, discount and cost are optional. The names that are understood are at the top of `Logic.gs`.

What the script may do: change this spreadsheet, read it as a PDF (Google asks for read access to Drive for that), send mail as you, call Claude, and run every morning.

## Set up Excel

1. Download [`excel/KPI-Report.xlsm`](excel/KPI-Report.xlsm). Right-click the file, open **Properties**, tick **Unblock**. Excel for Windows is needed.
2. Open it and allow the content. Fill in the tab **Settings**.
3. Paste your export into **Raw data**. Press **Update the report** on the tab **Report**.

The macros are in [`excel/Report.bas`](excel/Report.bas), the cleaning is in the `.m` files. `python excel/build.py` makes the workbook from them, so every change can be read as text.

## What it costs per month

| | |
|---|---|
| Google Sheets, Apps Script and mail | $0 |
| Claude, for one comment a month | under 1 cent |
| Excel version | your Microsoft 365 plan |
| Server | none |

Prices were checked in December 2026.

## When something goes wrong

| Case | What happens |
|---|---|
| A needed column is missing | you are told which one, the old report stays |
| The same export is pasted twice | double lines are counted once and listed |
| Claude is down or writes a wrong number twice | ready-made sentences are used, the report goes out on time |
| Google does not make the PDF | three tries, then a mail to the owner, and a new try the next morning |
| Two runs at the same time | the second one waits |
| The report of a month was already sent | it is not sent again by itself |

## Files and tests

```
sheets/   Logic.gs (all rules, no Google in it), Code.gs (menu, tabs, mail, PDF)
excel/    KPI-Report.xlsm and the sources it is made from
evals/    test set, measurements and their results
tests/    automatic tests
demo/     the small service that writes the comment on the demo page
site/     the demo page
```

```
npm ci --prefix demo
node --test "tests/*.test.mjs"
```

The demo service is only for the public page. It gets the totals of two months, never the rows. Each visitor has 10 comments an hour, and all visitors together have $0.10 a day. After that the page keeps the ready-made sentences. To run it yourself, copy `.env.example` to `.env`, fill in your key and start `docker compose up -d`.
