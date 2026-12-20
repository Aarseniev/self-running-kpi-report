Option Explicit
' Power Query cleans the rows and calculates the months (see the .m files). This module writes the page, locks months and makes the PDF.

Public LastMessage As String

Public Sub UpdateReport()
    If Not ReadAgain() Then Exit Sub
    Dim month As Date: month = LastFinishedMonth()
    If month = 0 Then Say "There are no usable lines yet. Paste your export into ""Raw data"".": Exit Sub
    WriteReport month
    Dim bad As Long: bad = CountRows("Problems")
    Say MonthText(month) & " is ready. " & IIf(bad = 0, "Every line could be used.", bad & IIf(bad = 1, " line", " lines") & " could not be used, see ""Problems"".")
End Sub

' Copies the clean rows of the month to the archive. Later changes in "Raw data" do not touch it any more.
Public Sub LockMonth()
    If Not ReadAgain() Then Exit Sub
    Dim month As Date: month = LastFinishedMonth()
    If month = 0 Then Say "There is no month to lock yet.": Exit Sub
    If IsLocked(month) Then Say MonthText(month) & " is already locked.": Exit Sub
    Dim ask As String: ask = "Lock " & MonthText(month) & " with a revenue of " & Cash(MonthValue(month, "Revenue"), 0) & "?"
    If CountRows("Problems") > 0 Then ask = ask & vbLf & CountRows("Problems") & " lines could not be used, see ""Problems""."
    If Not Agreed(ask) Then Exit Sub
    Dim rows As Variant, keep() As Variant, r As Long, c As Long, n As Long
    rows = Table("Clean").DataBodyRange.Value
    ReDim keep(1 To UBound(rows, 1), 1 To UBound(rows, 2))
    For r = 1 To UBound(rows, 1)
        If rows(r, 1) < DateAdd("m", 1, month) Then ' earlier months that were never locked go with it
            n = n + 1
            For c = 1 To UBound(rows, 2): keep(n, c) = rows(r, c): Next c
        End If
    Next r
    If n = 0 Then Say "There are no new rows to lock.": Exit Sub
    Dim archive As ListObject, used As Long: Set archive = Table("Archive")
    used = CountRows("Archive")
    archive.Resize archive.Range.Resize(used + n + 1)
    archive.Range.Offset(used + 1).Resize(n).Value = keep
    If Not ReadAgain() Then Exit Sub
    WriteReport month
    Say MonthText(month) & " is locked."
End Sub

Public Sub MakePdf()
    Dim path As String: path = PdfPath()
    If path = "" Then Say "Please save the workbook and update the report first.": Exit Sub
    Worksheets("Report").ExportAsFixedFormat 0, path
    Say "Saved: " & path
End Sub

' Opens a finished mail in Outlook. You read it and press Send.
Public Sub MailReport()
    Dim outlook As Object, mail As Object, path As String
    path = PdfPath()
    If path = "" Then Say "Please save the workbook and update the report first.": Exit Sub
    Worksheets("Report").ExportAsFixedFormat 0, path
    On Error Resume Next
    Set outlook = CreateObject("Outlook.Application")
    On Error GoTo 0
    If outlook Is Nothing Then Say "Outlook for Windows was not found. The PDF is saved: " & path: Exit Sub
    Set mail = outlook.CreateItem(0)
    mail.To = Setting("Recipients")
    mail.Subject = "Report: " & Worksheets("Report").Range("A1").Value
    mail.Body = Worksheets("Report").Range("A2").Value
    mail.Attachments.Add path
    mail.Display
End Sub

Private Function PdfPath() As String
    If ThisWorkbook.Path <> "" And Worksheets("Report").Range("A1").Value <> "" Then PdfPath = ThisWorkbook.Path & Application.PathSeparator & Replace(Worksheets("Report").Range("A1").Value, ":", ",") & ".pdf"
End Function

Private Function ReadAgain() As Boolean
    Dim used As Range, name As Variant
    On Error GoTo Broken
    Set used = Worksheets("Raw data").UsedRange
    Set used = Worksheets("Raw data").Range("A1", used.Cells(used.Rows.Count, used.Columns.Count))
    ThisWorkbook.Names("RawArea").RefersTo = "='Raw data'!" & used.Resize(Application.Max(2, used.Rows.Count), Application.Max(2, used.Columns.Count)).Address
    For Each name In Array("Problems", "Clean", "Months", "Parts")
        Table(CStr(name)).QueryTable.Refresh False
    Next name
    If CountRows("Problems") > 0 Then
        If Table("Problems").DataBodyRange.Cells(1, 1).Value = 0 Then Say Table("Problems").DataBodyRange.Cells(1, 2).Value & ". Nothing was changed.": Exit Function
    End If
    ReadAgain = True
    Exit Function
Broken:
    Say "The data could not be read: " & Err.Description
End Function

Private Sub WriteReport(month As Date)
    Dim s As Worksheet, last As Date, hasLast As Boolean, refunds As Variant, margin As Variant
    Set s = Worksheets("Report")
    last = DateAdd("m", -1, month)
    hasLast = HasMonth(last)
    s.Range("A1").Value = Setting("Company") & ": " & MonthText(month)
    s.Range("A2").Value = Comment(month)
    Tile s, 4, 1, Cash(MonthValue(month, "Revenue"), 0), Change(month, last, "Revenue")
    Tile s, 4, 4, Thousands(MonthValue(month, "Orders"), 0), Change(month, last, "Orders")
    Tile s, 4, 7, Cash(MonthValue(month, "Average order"), 2), Change(month, last, "Average order")
    If Val(Setting("Target")) > 0 Then Tile s, 4, 10, Percent(MonthValue(month, "Revenue") / Setting("Target"), 0), "of " & Cash(Setting("Target"), 0) Else Tile s, 4, 10, "no target", ""
    Tile s, 8, 1, Percent(MonthValue(month, "Refund share"), 1), Points(month, last, "Refund share")
    If MonthValue(month, "Gross margin") = "" Then Tile s, 8, 4, "no costs given", "" Else Tile s, 8, 4, Percent(MonthValue(month, "Gross margin"), 1), Points(month, last, "Gross margin")
    If MonthValue(month, "Customers") = 0 Then Tile s, 8, 7, "not given", "" Else Tile s, 8, 7, Thousands(MonthValue(month, "New customers"), 0), "of " & Thousands(MonthValue(month, "Customers"), 0)
    Tile s, 8, 10, Thousands(MonthValue(month, "Units"), 0), Change(month, last, "Units")

    s.Range("A48:L80").ClearContents
    Dim n As Long, m As Date, r As Long
    s.Range("A48").Value = "Month": s.Range("D48").Value = "Revenue"
    For n = 12 To 0 Step -1
        m = DateAdd("m", -n, month)
        If HasMonth(m) Then
            r = r + 1
            s.Cells(48 + r, 1).Value = "'" & Left$(MonthText(m), 3) & " " & Year(m)
            s.Cells(48 + r, 4).Value = MonthValue(m, "Revenue")
        End If
    Next n
    Draw s.ChartObjects("ByMonth").Chart, Union(s.Range("A48").Resize(r + 1), s.Range("D48").Resize(r + 1))
    r = WriteParts(s, 48, "channel", "Channel", month, last, "ByChannel")
    WriteParts s, 50 + r, "product", "Product", month, last, "ByProduct"
End Sub

' The eight largest parts of this month, next to the month before.
Private Function WriteParts(s As Worksheet, top As Long, kind As String, title As String, month As Date, last As Date, chart As String) As Long
    Dim names As Variant, i As Long, n As Long
    names = PartNames(kind, month, last, False)
    s.Cells(top, 6).Value = title: s.Cells(top, 9).Value = "This month": s.Cells(top, 10).Value = "Before"
    For i = 0 To UBound(names)
        If i > 7 Then Exit For
        n = n + 1
        s.Cells(top + n, 6).Value = "'" & names(i)
        s.Cells(top + n, 9).Value = PartValue(kind, CStr(names(i)), month)
        s.Cells(top + n, 10).Value = PartValue(kind, CStr(names(i)), last)
    Next i
    If n > 0 Then Draw s.ChartObjects(chart).Chart, Union(s.Cells(top, 6).Resize(n + 1), s.Cells(top, 9).Resize(n + 1, 2))
    WriteParts = n
End Function

' Excel forgets the colours when a chart gets new cells.
Private Sub Draw(c As Chart, cells As Range)
    c.SetSourceData cells, 2
    c.SeriesCollection(1).Format.Fill.ForeColor.RGB = RGB(37, 125, 224)
    If c.SeriesCollection.Count > 1 Then c.SeriesCollection(2).Format.Fill.ForeColor.RGB = RGB(184, 196, 208)
    c.Axes(2).TickLabels.NumberFormatLinked = True
End Sub

' The same sentences as the comment without AI in the Google Sheets version.
Public Function Comment(month As Date) As String
    Dim last As Date, hasLast As Boolean, t As String, now As Double, before As Double, parts As Collection, i As Long
    Set parts = New Collection
    last = DateAdd("m", -1, month): hasLast = HasMonth(last)
    now = MonthValue(month, "Revenue")
    If hasLast Then before = MonthValue(last, "Revenue")
    t = "Revenue was " & Cash(now, 0)
    If before <> 0 Then t = t & ", " & IIf(now >= before, "up ", "down ") & Percent(Abs(now / before - 1), 1) & " from " & Cash(before, 0)
    parts.Add t & "."
    If Val(Setting("Target")) > 0 Then parts.Add "The target was " & Cash(Setting("Target"), 0) & ". Revenue was " & Cash(Abs(now - Setting("Target")), 0) & IIf(now >= Setting("Target"), " above", " below") & " it."
    If hasLast Then
        If MonthValue(month, "Orders") <> MonthValue(last, "Orders") Then parts.Add "Orders went from " & Thousands(MonthValue(last, "Orders"), 0) & " to " & Thousands(MonthValue(month, "Orders"), 0) & "."
        If MonthValue(month, "Average order") <> MonthValue(last, "Average order") Then parts.Add "The average order went from " & Cash(MonthValue(last, "Average order"), 2) & " to " & Cash(MonthValue(month, "Average order"), 2) & "."
        AddMover parts, "channel", month, last
        AddMover parts, "product", month, last
        If Percent(MonthValue(month, "Refund share"), 1) <> Percent(MonthValue(last, "Refund share"), 1) Then parts.Add "Refunds went from " & Percent(MonthValue(last, "Refund share"), 1) & " to " & Percent(MonthValue(month, "Refund share"), 1) & " of sales (" & Cash(MonthValue(month, "Refunds"), 0) & ")."
    End If
    For i = 1 To Application.Min(5, parts.Count): Comment = Comment & IIf(i > 1, " ", "") & parts(i): Next i
End Function

Private Sub AddMover(parts As Collection, kind As String, month As Date, last As Date)
    Dim names As Variant, a As Double, b As Double
    names = PartNames(kind, month, last, True)
    If UBound(names) < 0 Then Exit Sub
    a = Whole(PartValue(kind, CStr(names(0)), month)): b = Whole(PartValue(kind, CStr(names(0)), last))
    If a = b Then Exit Sub
    parts.Add names(0) & IIf(a > b, " brought ", " lost ") & Cash(Abs(a - b), 0) & IIf(a > b, " more", " of revenue") & " (from " & Cash(b, 0) & " to " & Cash(a, 0) & ")."
End Sub

' Names of channels or products. byChange: the largest change first. Otherwise the largest revenue of this month first.
Private Function PartNames(kind As String, month As Date, last As Date, byChange As Boolean) As Variant
    Dim seen As Object, rows As Variant, r As Long, key As Variant, names As Variant, i As Long, j As Long, keep As Variant
    Set seen = CreateObject("Scripting.Dictionary")
    If CountRows("Parts") > 0 Then
        rows = Table("Parts").DataBodyRange.Value
        For r = 1 To UBound(rows, 1)
            If rows(r, 4) = kind And (rows(r, 1) = month Or rows(r, 1) = last) Then seen(rows(r, 2)) = 0
        Next r
    End If
    For Each key In seen.Keys
        If byChange Then seen(key) = Abs(Whole(PartValue(kind, CStr(key), month)) - Whole(PartValue(kind, CStr(key), last))) Else seen(key) = PartValue(kind, CStr(key), month)
    Next key
    names = seen.Keys
    For i = 1 To UBound(names)
        keep = names(i): j = i - 1
        Do While j >= 0
            If seen(names(j)) > seen(keep) Or (seen(names(j)) = seen(keep) And StrComp(names(j), keep, vbBinaryCompare) < 0) Then Exit Do
            names(j + 1) = names(j): j = j - 1
        Loop
        names(j + 1) = keep
    Next i
    PartNames = names
End Function

Private Function PartValue(kind As String, name As String, month As Date) As Double
    Dim rows As Variant, r As Long
    rows = Table("Parts").DataBodyRange.Value
    For r = 1 To UBound(rows, 1)
        If rows(r, 4) = kind And rows(r, 1) = month And rows(r, 2) = name Then PartValue = rows(r, 3): Exit Function
    Next r
End Function

Private Sub Tile(s As Worksheet, top As Long, left As Long, value As String, note As String)
    s.Cells(top + 1, left).Value = "'" & value
    s.Cells(top + 2, left).Value = "'" & note
End Sub

Private Function Change(month As Date, last As Date, column As String) As String
    If Not HasMonth(last) Then Exit Function
    If MonthValue(last, column) = 0 Then Exit Function
    Dim by As Double: by = MonthValue(month, column) / MonthValue(last, column) - 1
    Change = IIf(by >= 0, ChrW(9650), ChrW(9660)) & " " & Percent(Abs(by), 1) & " to the month before"
End Function

Private Function Points(month As Date, last As Date, column As String) As String
    If Not HasMonth(last) Then Exit Function
    If MonthValue(last, column) = "" Or MonthValue(month, column) = "" Then Exit Function
    Dim by As Double: by = (MonthValue(month, column) - MonthValue(last, column)) * 100
    Points = IIf(by >= 0, ChrW(9650), ChrW(9660)) & " " & Thousands(Abs(by), 1) & " points to the month before"
End Function

Private Function LastFinishedMonth() As Date
    Dim rows As Variant, r As Long, start As Date
    If CountRows("Months") = 0 Then Exit Function
    rows = Table("Months").DataBodyRange.Columns(1).Resize(, 2).Value
    start = DateSerial(Year(Setting("Today")), VBA.month(Setting("Today")), 1)
    For r = 1 To UBound(rows, 1)
        If rows(r, 1) < start Or LastFinishedMonth = 0 Then LastFinishedMonth = rows(r, 1)
    Next r
End Function

Private Function HasMonth(month As Date) As Boolean
    HasMonth = RowOf(month) > 0
End Function

Private Function RowOf(month As Date) As Long
    Dim hit As Variant
    If CountRows("Months") = 0 Then Exit Function
    hit = Application.Match(CLng(month), Table("Months").DataBodyRange.Columns(1), 0)
    If Not IsError(hit) Then RowOf = hit
End Function

Private Function MonthValue(month As Date, column As String) As Variant
    MonthValue = Table("Months").ListColumns(column).DataBodyRange.Cells(RowOf(month), 1).Value
    If IsEmpty(MonthValue) Then MonthValue = ""
End Function

Private Function IsLocked(month As Date) As Boolean
    If CountRows("Archive") > 0 Then IsLocked = Application.CountIfs(Table("Archive").ListColumns(1).DataBodyRange, ">=" & CLng(month), Table("Archive").ListColumns(1).DataBodyRange, "<" & CLng(DateAdd("m", 1, month))) > 0
End Function

Private Function Table(name As String) As ListObject
    Dim s As Worksheet, t As ListObject
    For Each s In ThisWorkbook.Worksheets
        For Each t In s.ListObjects
            If t.Name = name Then Set Table = t: Exit Function
        Next t
    Next s
End Function

Private Function CountRows(name As String) As Long
    If Not Table(name).DataBodyRange Is Nothing Then CountRows = Application.CountA(Table(name).DataBodyRange.Columns(2))
End Function

Private Function Setting(name As String) As Variant
    Setting = ThisWorkbook.Names(name).RefersToRange.Value
End Function

Private Function MonthText(month As Date) As String
    MonthText = Array("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")(VBA.month(month) - 1) & " " & Year(month)
End Function

Private Function Whole(n As Double) As Double
    Whole = Sgn(n) * Int(Abs(n) + 0.5)
End Function

' Numbers as 1,234.5 on every computer, also where Excel itself writes 1 234,5.
Private Function Thousands(ByVal n As Double, digits As Long) As String
    Dim t As String, i As Long, size As Double
    size = Int(Abs(n) * 10 ^ digits + 0.5)
    t = Trim$(Str$(size))
    Do While Len(t) <= digits: t = "0" & t: Loop
    Thousands = Left$(t, Len(t) - digits)
    For i = Len(Thousands) - 3 To 1 Step -3: Thousands = Left$(Thousands, i) & "," & Mid$(Thousands, i + 1): Next i
    If digits > 0 Then Thousands = Thousands & "." & Right$(t, digits)
    If n < 0 And size > 0 Then Thousands = "-" & Thousands
End Function

Private Function Cash(ByVal n As Double, digits As Long) As String
    Cash = Replace(IIf(Left$(Thousands(n, digits), 1) = "-", "-", "") & Setting("Currency") & Replace(Thousands(n, digits), "-", ""), "--", "-")
End Function

Private Function Percent(ByVal share As Double, digits As Long) As String
    Percent = Thousands(share * 100, digits) & "%"
End Function

Private Sub Say(text As String)
    LastMessage = text
    If Application.UserControl Then MsgBox text, vbInformation, "KPI report"
End Sub

Private Function Agreed(text As String) As Boolean
    Agreed = True
    If Application.UserControl Then Agreed = MsgBox(text, vbYesNo + vbQuestion, "KPI report") = vbYes
End Function

Public Function Told() As String
    Told = LastMessage
End Function
