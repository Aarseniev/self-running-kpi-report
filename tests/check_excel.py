"""Runs the workbook in the real Excel and compares it with the Google Sheets rules, line by line and month by month.
python tests/check_excel.py    needs Windows with Excel, Node and pywin32. Writes evals/results/excel.json"""
import datetime
import json
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time

import win32com.client as com

ROOT = pathlib.Path(__file__).resolve().parent.parent
STYLES = ["webshop", "till", "american", "german", "typed", "books"]
wrong = []


def now(name, good, got=""):
    print("   ok " if good else "FAILED", name, "" if good else got)
    if not good:
        wrong.append(name)


def node(tables):
    """What the Google Sheets rules make of the same tables."""
    code = """const {load}=await import('./evals/load.mjs');const L=load();let t='';for await(const x of process.stdin)t+=x;
    console.log(JSON.stringify(JSON.parse(t).map(({table,archive,today})=>{const c=L.cleanRows(table,{dayFirst:true,today,archive,channels:{web:'Online shop',website:'Online shop'}}),months=L.allMonths((archive||[]).concat(c.rows)),
    open=months.filter(m=>m.month<today.slice(0,7)),i=months.indexOf(open.at(-1));return {...c,months,plain:i<0?'':L.plainComment(L.findFacts(months[i],months[i-1],{currency:'£',target:12000}))}})))"""
    r = subprocess.run(["node", "--input-type=module", "-e", code], input=json.dumps(tables), capture_output=True, text=True, encoding="utf-8", cwd=ROOT, check=True)
    return json.loads(r.stdout)


def day(v):
    return v.strftime("%Y-%m-%d") if isinstance(v, datetime.datetime) else v


def table(book, sheet, name):
    body = book.Worksheets(sheet).ListObjects(name).DataBodyRange
    rows = [list(r) for r in body.Value] if body is not None else []
    return [r for r in rows if any(c is not None for c in r)]


def paste(book, cells):
    sheet = book.Worksheets("Raw data")
    sheet.Cells.ClearContents()
    if cells:
        width = max(map(len, cells))
        sheet.Range(sheet.Cells(1, 1), sheet.Cells(len(cells), width)).Value = [list(r) + [""] * (width - len(r)) for r in cells]


def run(x, book, macro):
    x.Run(f"'{book.Name}'!{macro}")
    return x.Run(f"'{book.Name}'!Told")


def close(a, b):
    return a == b or (a is not None and b is not None and not isinstance(a, str) and abs(a - b) < 1e-9)


def same_months(book, want):
    got, out = table(book, "Months", "Months"), []
    for g, w in zip(got, want):
        mine = [day(g[0])[:7], *g[1:]]
        his = [w["month"], *(w[k] for k in ("revenue", "orders", "average", "units", "refunds", "refundRate", "margin", "customers", "newCustomers"))]
        if not all(close(a, b) for a, b in zip(mine, his)):
            out.append((mine, his))
    return len(got) == len(want) and not out, out[:2]


x = com.DispatchEx("Excel.Application")
x.DisplayAlerts = False
try:
    with tempfile.TemporaryDirectory() as t:
        file = pathlib.Path(t, "KPI-Report.xlsm")
        shutil.copy(sys.argv[1] if len(sys.argv) > 1 else ROOT / "excel/KPI-Report.xlsm", file)
        book = x.Workbooks.Open(str(file))
        book.Worksheets("Settings").Range("B8").Value = "2026-12-20"
        sets = [json.loads((ROOT / f"evals/set/{s}.json").read_text("utf-8"))["table"] for s in STYLES]
        want = node([{"table": s, "today": "2026-12-20"} for s in sets])
        lines = right = bad = caught = 0
        seconds = []
        for style, cells, w in zip(STYLES, sets, want):
            paste(book, cells)
            started = time.time()
            said = run(x, book, "UpdateReport")
            seconds.append(time.time() - started)
            got = [[day(r[0]), *(c or "" for c in r[1:5]), *r[5:]] for r in table(book, "Clean data", "Clean")]
            rows = [[r[k] for k in ("date", "order", "channel", "product", "customer", "quantity", "price", "discount", "cost", "revenue")] for r in w["rows"]]
            lines += len(rows)
            good = sum(all(close(a, b) for a, b in zip(g, r)) for g, r in zip(got, rows))
            right += good
            now(f"{style}: {len(rows)} clean rows are the same", good == len(rows) == len(got), [len(got), [p for p in zip(got, rows) if p[0] != p[1]][:2], said])
            problems, theirs = [(r[0], r[1]) for r in table(book, "Problems", "Problems")], [(p["line"], p["why"]) for p in w["problems"]]
            bad += len(theirs)
            caught += len(set(problems) & set(theirs))
            now(f"{style}: {len(theirs)} problems are the same", problems == theirs, [set(problems) ^ set(theirs)])
            now(f"{style}: the months are the same", *same_months(book, w["months"]))
            comment = book.Worksheets("Report").Range("A2").Value
            now(f"{style}: the comment is the same", comment == w["plain"], [comment, w["plain"]])
        print("seconds for one update:", [round(s, 1) for s in seconds])
        if "keep" in sys.argv:
            for c in book.Worksheets("Report").ChartObjects():
                c.Chart.Export(str(ROOT / f"data/shots/excel-{c.Name}.png"))
        print(run(x, book, "MakePdf"))
        pdf = list(pathlib.Path(t).glob("*.pdf"))
        now("the PDF is saved with the name of the month", len(pdf) == 1 and pdf[0].name == "Quillbrook Tea, November 2026.pdf" and pdf[0].read_bytes()[:4] == b"%PDF", pdf)
        if pdf and (ROOT / "data").exists():
            shutil.copy(pdf[0], ROOT / "data/excel-report.pdf")

        now("the month is locked", run(x, book, "LockMonth") == "November 2026 is locked.", x.Run(f"'{book.Name}'!Told"))
        archive = table(book, "Archive", "Archive")
        now("the archive has all rows", len(archive) == len(want[-1]["rows"]), [len(archive)])
        now("a second time nothing happens", "already locked" in run(x, book, "LockMonth") and len(table(book, "Archive", "Archive")) == len(archive))
        now("the numbers are the same from the archive", *same_months(book, want[-1]["months"]))
        head = ["Date", "Order", "Channel", "Product", "Customer", "Qty", "Price"]
        paste(book, [head, ["20/11/2026", "X1", "web", "Earl Grey 100 g", "", "1000", "£9.00"], ["03/12/2026", "X2", "web", "Earl Grey 100 g", "", "2", "£9.00"]])
        run(x, book, "UpdateReport")
        now("a locked month does not change any more", *same_months(book, node([{"table": [head, ["03/12/2026", "X2", "web", "Earl Grey 100 g", "", "2", "£9.00"]], "today": "2026-12-20", "archive": want[-1]["rows"]}])[0]["months"]))
        now("and the late line is reported", [r[1] for r in table(book, "Problems", "Problems")] == ["The month is locked and this line is new"], table(book, "Problems", "Problems"))
        paste(book, [["Name", "Phone"], ["x", "1"]])
        said = run(x, book, "UpdateReport")
        now("the wrong table gives a clear message", "columns are missing" in said and "date" in said, said)
        paste(book, [])
        said = run(x, book, "UpdateReport")
        now("an empty tab gives a clear message", "missing" in said or "ready" in said or "no usable" in said, said)
        book.Save()
        book.Close(False)
        book = x.Workbooks.Open(str(file))
        now("the file opens again after saving", book.HasVBProject)
        book.Close(False)
finally:
    x.Quit()
(ROOT / "evals/results/excel.json").write_text(json.dumps({"rows": lines, "rows the same": right, "problems": bad, "problems the same": caught, "seconds for one update": sorted(round(s, 1) for s in seconds)}, indent=1), "utf-8")
print("ALL PASSED" if not wrong else f"{len(wrong)} FAILED")
sys.exit(bool(wrong))
