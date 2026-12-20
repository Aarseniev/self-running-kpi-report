"""Makes KPI-Report.xlsm from the .m and .bas files with the installed Excel for Windows.
python excel/build.py    needs: pip install pywin32"""
import os
import pathlib
import re
import shutil
import sys
import tempfile
import zipfile

import pythoncom
import win32com.client as com

import vbaproject

HERE = pathlib.Path(__file__).resolve().parent
TABS = ["Report", "Raw data", "Problems", "Clean data", "Months", "Parts", "Archive", "Settings"]
HEAD = ["Date", "Order", "Channel", "Product", "Customer", "Quantity", "Price", "Discount", "Cost", "Revenue"]
SETTINGS = [
    ("Company", "Quillbrook Tea", "Shown on top of the report"), ("Recipients", "", "Who gets the mail, separated by semicolons"), ("Currency", "£", ""), ("Target", 12000, "Revenue target for a month. 0: no target"),
    ("DayFirst", "yes", "In 03/11, does the day come first? Only used when the pasted dates do not show it themselves"), ("Channels", "web = Online shop, website = Online shop", "Same channel, other name"), ("Today", "=TODAY()", "Leave this as it is"),
]
INK, GREY, LINE, BLUE, PALE = (int(h[4:6] + h[2:4] + h[0:2], 16) for h in ("191919", "666666", "dddddd", "257de0", "b8c4d0"))


def excel():
    x = com.DispatchEx("Excel.Application")
    x.DisplayAlerts = False
    return x


def look(target, code):
    """A number format in English notation, also when Excel and Windows speak another language."""
    target._oleobj_.Invoke(target._oleobj_.GetIDsOfNames("NumberFormat"), 1033, pythoncom.DISPATCH_PROPERTYPUT, 0, code)


def query(book, sheet, name):
    """Loads a Power Query into a table."""
    source = f'OLEDB;Provider=Microsoft.Mashup.OleDb.1;Data Source=$Workbook$;Location={name};Extended Properties=""'
    table = sheet.ListObjects.Add(0, source, None, 1, sheet.Range("A1"))
    q = table.QueryTable
    q.CommandType, q.CommandText, q.BackgroundQuery = 2, f"SELECT * FROM [{name}]", False
    q.PreserveFormatting, q.AdjustColumnWidth, q.RefreshStyle = True, True, 1
    q.Refresh(False)
    table.Name, table.TableStyle = name, "TableStyleLight1"
    return table


def page(s):
    """The empty report page: places, looks, charts and buttons."""
    def both(*places):  # "A1,B1" would need another separator on some computers
        return s.Application.Union(*(s.Range(x) for x in places))

    s.Activate()
    s.Application.ActiveWindow.DisplayGridlines = False
    s.Cells.Font.Name, s.Cells.Font.Size, s.Cells.Font.Color = "Calibri", 10, INK
    s.Columns("A:L").ColumnWidth = 9.3
    s.Range("A1").Font.Size, s.Range("A1").Font.Bold = 20, True
    text = s.Range("A2:L2")
    text.Merge()
    text.WrapText, text.VerticalAlignment, text.Font.Size, s.Rows(2).RowHeight = True, -4160, 11, 50
    names = ["Revenue", "Orders", "Average order", "Target reached", "Refunds, share of sales", "Gross margin", "New customers", "Pieces sold"]
    for i, name in enumerate(names):
        row, col = 4 + i // 4 * 4, 1 + i % 4 * 3
        s.Cells(row, col).Value, s.Cells(row, col).Font.Color = name, GREY
        s.Cells(row + 1, col).Font.Size, s.Cells(row + 1, col).Font.Bold = 18, True
        s.Cells(row + 2, col).Font.Size, s.Cells(row + 2, col).Font.Color = 8, GREY
    s.Range("A48:L80").Font.Size = 9
    look(both("D49:D80", "I49:J80"), "#,##0")
    both("D48:D80", "I48:J80").HorizontalAlignment = -4152
    for name, title, kind, box in (("ByMonth", "Revenue by month", 51, "A12:L27"), ("ByChannel", "Revenue by channel", 57, "A29:F46"), ("ByProduct", "Revenue by product", 57, "G29:L46")):
        r = s.Range(box)
        o = s.ChartObjects().Add(r.Left, r.Top, r.Width - 6, r.Height)
        o.Name, c = name, o.Chart
        c.ChartType = kind
        s.Range("A48").Value, s.Range("D48").Value, s.Range("A49").Value, s.Range("D49").Value = "Month", "Revenue", "-", 1
        c.SetSourceData(both("A48:A49", "D48:D49"), 2)
        c.ChartArea.Format.Line.Visible = False
        c.HasTitle = True
        c.ChartTitle.Text, c.ChartTitle.Format.TextFrame2.TextRange.Font.Size = title, 12
        c.ChartGroups(1).GapWidth = 60
        c.Axes(2).MajorGridlines.Format.Line.ForeColor.RGB = LINE
        c.Axes(1).TickLabels.Font.Size = c.Axes(2).TickLabels.Font.Size = 8
        look(c.Axes(2).TickLabels, "#,##0")
        if kind == 57:  # two kinds of bars: this month and the one before. The largest is on top.
            c.SetSourceData(both("A48:A49", "D48:E49"), 2)
            c.Axes(1).ReversePlotOrder, c.Axes(1).Crosses = True, 2
            c.HasLegend = True
            c.Legend.Position = -4160
            c.SeriesCollection(2).Format.Fill.ForeColor.RGB = PALE
        else:
            c.HasLegend = False
        c.SeriesCollection(1).Format.Fill.ForeColor.RGB = BLUE
    s.Range("A48:L80").ClearContents()
    place = s.Range("N2")
    for i, (label, macro) in enumerate((("Update the report", "UpdateReport"), ("Lock the month", "LockMonth"), ("Save as PDF", "MakePdf"), ("Mail with Outlook", "MailReport"))):
        b = s.Shapes.AddShape(5, place.Left, place.Top + i * 36, 130, 28)
        b.Name, b.OnAction = macro, macro
        b.Fill.ForeColor.RGB, b.Line.Visible = BLUE if i == 0 else 0xEEEEEE, False
        t = b.TextFrame2
        t.TextRange.Text, t.TextRange.Font.Size, t.VerticalAnchor, t.TextRange.ParagraphFormat.Alignment = label, 11, 3, 2
        t.TextRange.Font.Fill.ForeColor.RGB = 0xFFFFFF if i == 0 else INK
    p = s.PageSetup
    p.PrintArea, p.Zoom, p.FitToPagesWide, p.FitToPagesTall, p.PaperSize, p.Orientation, p.CenterHorizontally = "$A$1:$L$72", False, 1, 1, 9, 1, True


def workbook(x, target):
    book = x.Workbooks.Add()
    while book.Worksheets.Count < len(TABS):
        book.Worksheets.Add(None, book.Worksheets(book.Worksheets.Count))
    for i, name in enumerate(TABS):
        book.Worksheets(i + 1).Name = name
    tab = book.Worksheets
    s = tab("Settings")
    s.Range("A1:C1").Value = [["Setting", "Value", "What it does"]]
    for i, (name, value, why) in enumerate(SETTINGS):
        s.Cells(i + 2, 1).Value, s.Cells(i + 2, 3).Value = name, why
        if value == "=TODAY()":
            s.Cells(i + 2, 2)._oleobj_.Invoke(s.Cells(i + 2, 2)._oleobj_.GetIDsOfNames("Formula"), 1033, pythoncom.DISPATCH_PROPERTYPUT, 0, value)
        else:
            s.Cells(i + 2, 2).Value = value
        book.Names.Add(name, f"=Settings!$B${i + 2}")
    look(s.Range("B8"), "yyyy-mm-dd")
    s.Range("A1:C1").Font.Bold, s.Columns("A").ColumnWidth, s.Columns("B").ColumnWidth, s.Columns("C").ColumnWidth, s.Columns("B").HorizontalAlignment = True, 14, 44, 90, -4131
    look(tab("Raw data").Cells, "@")  # as text, so Excel does not turn 03/11 into 11 March
    book.Names.Add("RawArea", "='Raw data'!$A$1:$B$2")
    a = tab("Archive")
    a.Range("A1:J1").Value = [HEAD]
    look(a.Columns("A"), "yyyy-mm-dd")
    look(a.Columns("B"), "@")
    archive = a.ListObjects.Add(1, a.Range("A1:J2"), None, 1)
    archive.Name, archive.TableStyle = "Archive", "TableStyleLight1"
    for name in ("Read", "Stored", "Clean", "Problems", "Sales", "Months", "Parts"):
        book.Queries.Add(name, (HERE / f"{name}.m").read_text("utf-8"))
    for sheet, name in (("Problems", "Problems"), ("Clean data", "Clean"), ("Months", "Months"), ("Parts", "Parts")):
        query(book, tab(sheet), name)
    for sheet, columns, code in (("Clean data", "A:A", "yyyy-mm-dd"), ("Months", "A:A", "yyyy-mm"), ("Parts", "A:A", "yyyy-mm"), ("Months", "G:H", "0.0%")):
        look(tab(sheet).Range(columns), code)
    tab("Parts").Visible = 0
    page(tab("Report"))
    tab("Report").Range("A1").Select()
    book.SaveAs(str(target), 51)
    book.Close(False)


def add_macros(plain, target):
    """Puts the macros into the saved file: Excel itself only allows this by hand or after lowering a security setting."""
    codes = [f"Sheet{i + 1}" for i in range(len(TABS))]
    with zipfile.ZipFile(plain) as old, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as new:
        for item in old.namelist():
            if item.startswith("xl/printerSettings/"):
                continue
            data = old.read(item)
            # Excel writes the name of the user, the folder and the printer into the file. They are not for the public.
            if item == "docProps/core.xml":
                data = re.sub(rb"<(dc:creator|cp:lastModifiedBy)>.*?</", rb"<\1>KPI report</", data, flags=re.S)
            if item == "xl/workbook.xml":
                data = re.sub(rb"<mc:AlternateContent.*?</mc:AlternateContent>", b"", data, flags=re.S)
            if item.startswith("xl/worksheets/_rels/"):
                data = re.sub(rb'<Relationship [^>]*printerSettings[^>]*/>', b"", data)
            if item.startswith("xl/worksheets/sheet"):
                data = re.sub(rb'(<pageSetup[^>]*?) r:id="\w+"', rb"\1", data)
            if item == "[Content_Types].xml":
                data = data.replace(b"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml", b"application/vnd.ms-excel.sheet.macroEnabled.main+xml")
                data = data.replace(b"</Types>", b'<Override PartName="/xl/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>')
            if item == "xl/_rels/workbook.xml.rels":
                data = data.replace(b"</Relationships>", b'<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>')
            if item == "xl/workbook.xml":
                data = re.sub(rb"<workbookPr(?: codeName=\"\w+\")?", b'<workbookPr codeName="ThisWorkbook"', data, count=1)
            if m := re.fullmatch(r"xl/worksheets/sheet(\d+)\.xml", item):
                code = codes[int(m[1]) - 1].encode()
                data = re.sub(rb"<sheetPr(?: codeName=\"\w+\")?", b'<sheetPr codeName="' + code + b'"', data, count=1) if b"<sheetPr" in data else re.sub(rb"(<worksheet[^>]*>)", rb'\1<sheetPr codeName="' + code + b'"/>', data, count=1)
            new.writestr(item, data)
        new.writestr("xl/vbaProject.bin", vbaproject.build({"KpiReport": (HERE / "Report.bas").read_text("utf-8")}, codes))
    with zipfile.ZipFile(target) as z:
        for item in z.namelist():
            for word in filter(None, (os.environ.get("USERNAME"), os.environ.get("COMPUTERNAME"))):
                assert word.lower().encode() not in z.read(item).lower() and word.encode("utf-16-le") not in z.read(item), f"personal data in {item}"


def main(target=HERE / "KPI-Report.xlsm"):
    x = excel()
    try:
        with tempfile.TemporaryDirectory() as t:
            plain, mixed = pathlib.Path(t, "plain.xlsx"), pathlib.Path(t, "mixed.xlsm")
            workbook(x, plain)
            add_macros(plain, mixed)
            shutil.copy(mixed, target)
        print("made", target, target.stat().st_size // 1024, "KB")
    finally:
        x.Quit()


if __name__ == "__main__":
    main(*map(pathlib.Path, sys.argv[1:]))
