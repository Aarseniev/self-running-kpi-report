// Reads the pasted cells with the same rules as sheets/Logic.gs. Every line gets a Status: ok, problem or left out.
let
    Columns = [
        date = {"date", "order date", "created at", "created", "day", "paid at", "invoice date", "sale date"},
        order = {"order", "order no", "order no.", "order number", "order id", "name", "invoice", "invoice no", "receipt", "receipt no", "id"},
        channel = {"channel", "sales channel", "source", "store", "location", "shop"},
        product = {"product", "item", "product name", "item name", "lineitem name", "description", "title"},
        customer = {"customer", "email", "e-mail", "customer email", "customer name", "client", "buyer"},
        quantity = {"quantity", "qty", "lineitem quantity", "units", "pcs", "amount of items"},
        price = {"price", "unit price", "lineitem price", "price each", "item price", "net price"},
        discount = {"discount", "discount amount", "lineitem discount", "reduction"},
        cost = {"cost", "unit cost", "cost per item", "cost price", "purchase price"}
    ],
    Needed = {"date", "order", "quantity", "price"},
    Digits = {"0".."9"},
    Letters = {"a".."z"},
    MonthStart = {"jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"},

    AsText = (v) => if v = null then "" else if v is number then Number.ToText(v, "0.##########", "en-US") else if v is datetime or v is date then Date.ToText(Date.From(v), "yyyy-MM-dd", "en-US") else Text.From(v, "en-US"),
    Squash = (v) => Text.Combine(List.Select(Text.SplitAny(AsText(v), " #(00A0)#(2007)#(202F)#(tab)#(lf)#(cr)"), each _ <> ""), " "),
    IsDigits = (t) => t <> "" and Text.Select(t, Digits) = t,
    IsLetters = (t) => t <> "" and Text.Select(Text.Lower(t), Letters) = Text.Lower(t),

    // null: empty. "?": not a number.
    ReadNumber = (v) =>
        let
            t0 = Text.Replace(Text.Remove(Squash(v), {" "}), "#(2212)", "-"),
            brackets = Text.StartsWith(t0, "(") and Text.EndsWith(t0, ")") and Text.Length(t0) > 2,
            t1 = if brackets then Text.Middle(t0, 1, Text.Length(t0) - 2) else t0,
            CutStart = (t) => if Text.StartsWith(Text.Upper(t), "US$") then Text.Middle(t, 3) else if List.Contains({"£", "$", "€"}, Text.Start(t, 1)) then Text.Middle(t, 1) else if Text.Length(t) > 3 and IsLetters(Text.Start(t, 3)) then Text.Middle(t, 3) else t,
            CutEnd = (t) => if List.Contains({"£", "$", "€"}, Text.End(t, 1)) then Text.Start(t, Text.Length(t) - 1) else if Text.Length(t) > 3 and IsLetters(Text.End(t, 3)) then Text.Start(t, Text.Length(t) - 3) else t,
            MinusStart = (p) => if Text.StartsWith(p{0}, "-") then {Text.Middle(p{0}, 1), p{1} + 1} else p,
            MinusEnd = (p) => if Text.EndsWith(p{0}, "-") then {Text.Start(p{0}, Text.Length(p{0}) - 1), p{1} + 1} else p,
            a = MinusStart({t1, 0}),
            b = MinusStart({CutStart(a{0}), a{1}}),
            c = MinusEnd(b),
            d = MinusEnd({CutEnd(c{0}), c{1}}),
            n = d{0},
            comma = Text.PositionOf(n, ",", Occurrence.Last),
            dot = Text.PositionOf(n, ".", Occurrence.Last),
            Grouped = (t, sep) => let p = Text.Split(t, sep) in List.Count(p) > 1 and IsDigits(p{0}) and Text.Length(p{0}) <= 3 and List.AllTrue(List.Transform(List.Skip(p), each IsDigits(_) and Text.Length(_) = 3)),
            plain =
                if comma >= 0 and dot >= 0 then
                    let big = if comma > dot then "." else ",", cut = List.Max({comma, dot}), whole = Text.Start(n, cut), rest = Text.Middle(n, cut + 1)
                    in if Grouped(whole, big) and IsDigits(rest) then Text.Remove(whole, {big}) & "." & rest else "?"
                else if comma >= 0 then if Grouped(n, ",") then Text.Remove(n, {","}) else Text.ReplaceRange(n, Text.PositionOf(n, ","), 1, ".")
                else if List.Count(Text.Split(n, ".")) > 2 then if Grouped(n, ".") then Text.Remove(n, {"."}) else "?"
                else n,
            good = plain <> "?" and IsDigits(Text.Remove(plain, {"."})) and List.Count(Text.Split(plain, ".")) <= 2 and d{1} <= 1,
            value = if good then Number.FromText(if Text.StartsWith(plain, ".") then "0" & plain else plain, "en-US") else 0
        in
            if t0 = "" or t0 = "-" then null else if good then value * (if brackets then -1 else 1) * (if d{1} = 1 then -1 else 1) else "?",

    // null: not a real date.
    ReadDate = (v, dayFirst) =>
        let
            t = Text.Lower(Squash(v)),
            serial = Text.Length(t) >= 5 and IsDigits(Text.Start(t, 5)) and (t = Text.Start(t, 5) or Text.Middle(t, 5, 1) = ".") and List.Contains({"3", "4"}, Text.Start(t, 1)),
            parts0 = List.Select(Text.SplitAny(t, " -/.,"), each _ <> ""),
            parts = if List.Count(parts0) > 3 and IsLetters(parts0{0}) and List.Contains({"mon", "tue", "wed", "thu", "fri", "sat", "sun"}, Text.Start(parts0{0}, 3)) then List.Skip(parts0) else parts0,
            Day = (p) => if IsDigits(p) then p else if Text.Length(p) > 2 and List.Contains({"st", "nd", "rd", "th"}, Text.End(p, 2)) then Text.Start(p, Text.Length(p) - 2) else p,
            MonthNo = (p) => Text.From(List.PositionOf(MonthStart, Text.Start(p, 3)) + 1),
            p0 = parts{0}, p1 = parts{1}, p2 = parts{2},
            ymd =
                if List.Count(parts) < 3 then {"", "", ""}
                else if IsDigits(p0) and Text.Length(p0) = 4 then {p0, p1, Text.Split(p2, "t"){0}}
                else if IsLetters(p0) then {p2, MonthNo(p0), Day(p1)}
                else if IsLetters(p1) then {p2, MonthNo(p1), Day(p0)}
                else if dayFirst then {p2, p1, p0}
                else {p2, p0, p1},
            fits = List.AllTrue(List.Transform(ymd, IsDigits)) and List.Contains({2, 4}, Text.Length(ymd{0})) and Text.Length(ymd{1}) <= 2 and Text.Length(ymd{2}) <= 2,
            y = Number.FromText(ymd{0})
        in
            if serial then Date.AddDays(#date(1899, 12, 30), Number.FromText(Text.Start(t, 5)))
            else if fits then try #date(if y < 100 then 2000 + y else y, Number.FromText(ymd{1}), Number.FromText(ymd{2})) otherwise null
            else null,

    Setting = (name) => Excel.CurrentWorkbook(){[Name = name]}[Content]{0}[Column1],
    IsYes = (v) => List.Contains({"yes", "y", "true", "1"}, Text.Lower(Squash(v))),
    Today = Date.From(Setting("Today")),
    ChannelNames = List.Transform(List.Select(Text.Split(AsText(Setting("Channels")), ","), each Text.Contains(_, "=")), each {Text.Lower(Squash(Text.BeforeDelimiter(_, "="))), Squash(Text.AfterDelimiter(_, "="))}),
    Archive = Table.SelectRows(Excel.CurrentWorkbook(){[Name = "Archive"]}[Content], each [Order] <> null),
    Key = (date, order, product, quantity, price, discount) => Text.Lower(Text.Combine({Date.ToText(Date.From(date), "yyyy-MM-dd", "en-US"), AsText(order), AsText(product), AsText(quantity), AsText(price), AsText(discount)}, "|")),
    ArchiveKeys = List.Buffer(Table.TransformRows(Archive, each Key([Date], [Order], [Product], [Quantity], [Price], [Discount]))),
    LockedMonths = List.Buffer(List.Distinct(Table.TransformRows(Archive, each Date.ToText(Date.From([Date]), "yyyy-MM", "en-US")))),

    Cells = List.Buffer(Table.ToRows(Excel.CurrentWorkbook(){[Name = "RawArea"]}[Content])),
    Name = (v) => Squash(Text.Replace(Text.Replace(Text.Replace(Text.Lower(AsText(v)), "_", " "), "*", " "), ":", " ")),
    Places = (line) =>
        let names = List.Transform(line, Name)
        in List.Accumulate(Record.FieldNames(Columns), [], (found, key) =>
            let hits = List.Select(List.Transform(Record.Field(Columns, key), each List.PositionOf(names, _)), each _ >= 0 and not List.Contains(Record.ToList(found), _))
            in if List.IsEmpty(hits) then found else Record.AddField(found, key, hits{0})),
    Tops = List.Transform(List.FirstN(Cells, 15), Places),
    Missing = List.Transform(Tops, each List.Difference(Needed, Record.FieldNames(_))),
    HeadLine = List.PositionOf(List.Transform(Missing, List.Count), 0),
    At = if HeadLine < 0 then [] else Tops{HeadLine},
    Closest = if List.IsEmpty(Missing) then Needed else List.First(List.Sort(Missing, each List.Count(_))),
    Body = if HeadLine < 0 then {} else List.Skip(Cells, HeadLine + 1),
    Cell = (line, key) => if Record.HasFields(At, key) then line{Record.Field(At, key)} else null,

    Slashed = List.Transform(Body, each List.FirstN(Text.SplitAny(Squash(Cell(_, "date")), "-/."), 3)),
    Plain = List.Transform(List.Select(Slashed, each List.Count(_) = 3 and IsDigits(_{0}) and IsDigits(_{1}) and Text.Length(_{0}) <= 2 and Text.Length(_{1}) <= 2), each {Number.FromText(_{0}), Number.FromText(_{1})}),
    DayVotes = List.Count(List.Select(Plain, each _{0} > 12)),
    MonthVotes = List.Count(List.Select(Plain, each _{1} > 12)),
    DayFirst = if DayVotes = MonthVotes then IsYes(Setting("DayFirst")) else DayVotes > MonthVotes,

    Line = (cells, number) =>
        let
            texts = List.Transform(cells, Squash),
            filled = List.Select(texts, each _ <> ""),
            dateText = Squash(Cell(cells, "date")),
            isHeader = List.AllTrue(List.Transform(Needed, (k) => List.Contains(Record.Field(Columns, k), Text.Lower(Squash(Cell(cells, k)))))),
            IsTotal = (t) => let w = Text.Split(Text.Lower(t), " ") in Text.Start(w{0}, 5) = "total" or w{0} = "subtotal" or (List.Count(w) > 1 and List.Contains({"sub", "grand"}, w{0}) and w{1} = "total"),
            left = List.IsEmpty(filled) or isHeader or (dateText = "" and List.AnyTrue(List.Transform(filled, IsTotal))),
            orderText = Squash(Cell(cells, "order")),
            order = if Text.StartsWith(orderText, "#") then Text.Middle(orderText, 1) else orderText,
            date = ReadDate(Cell(cells, "date"), DayFirst),
            quantity = ReadNumber(Cell(cells, "quantity")),
            price = ReadNumber(Cell(cells, "price")),
            discount = ReadNumber(Cell(cells, "discount")),
            cost = ReadNumber(Cell(cells, "cost")),
            why =
                if dateText = "" then "The date is missing" else if date = null then "This is not a date" else if date > Today then "The date is in the future"
                else if order = "" then "The order number is missing"
                else if quantity = null then "The quantity is missing" else if quantity = "?" then "The quantity is not a whole number" else if quantity = 0 or Number.Round(quantity) <> quantity then "The quantity is not a whole number"
                else if price = null then "The price is missing" else if price = "?" then "The price is not a number" else if price < 0 then "The price is not a number"
                else if discount = "?" then "The discount is not a number" else if cost = "?" then "The cost is not a number" else null,
            ok = not left and why = null,
            channel0 = Squash(Cell(cells, "channel")),
            renamed = List.Select(ChannelNames, each _{0} = Text.Lower(channel0)),
            product0 = Squash(Cell(cells, "product")),
            Money = (n) => Number.Round(n, 2, RoundingMode.AwayFromZero),
            saved = if ok then Money(Number.Abs(if discount = null then 0 else discount)) * Number.Sign(quantity) else null
        in
            [
                Line = number, Status = if left then "left out" else if ok then "ok" else "problem", Why = why, Text = Text.Start(Text.Combine(filled, " | "), 200),
                Date = if ok then date else null, Order = order,
                Channel = if channel0 = "" then "Not given" else if List.IsEmpty(renamed) then channel0 else renamed{0}{1},
                Product = if product0 = "" then "Not given" else product0, Customer = Text.Lower(Squash(Cell(cells, "customer"))),
                Quantity = if ok then quantity else null, Price = if ok then Money(price) else null, Discount = saved,
                Cost = if ok and cost <> null then Money(Number.Abs(cost)) else null,
                Revenue = if ok then Money(quantity * Money(price) - saved) else null
            ],

    Type = type table [Line = number, Status = text, Why = text, Text = text, Date = date, Order = text, Channel = text, Product = text, Customer = text, Quantity = number, Price = number, Discount = number, Cost = number, Revenue = number],
    Lines = Table.FromRecords(List.Transform(List.Positions(Body), (i) => Line(Body{i}, HeadLine + 2 + i)), Type),
    Keyed = Table.Buffer(Table.AddColumn(Lines, "Key", each if [Status] = "ok" then Key([Date], [Order], [Product], [Quantity], [Price], [Discount]) else null, type text)),
    First = Table.Group(Table.SelectRows(Keyed, each [Status] = "ok"), {"Key"}, {{"First", each List.Min([Line]), type number}}),
    Joined = Table.Join(Keyed, {"Key"}, Table.RenameColumns(First, {{"Key", "Key2"}}), {"Key2"}, JoinKind.LeftOuter),
    Judged = Table.AddColumn(Joined, "Judge", each
        if [Status] <> "ok" then {[Status], [Why]}
        else if [First] <> [Line] then {"problem", "The same as line " & Text.From([First]) & ", counted once"}
        else if List.Contains(ArchiveKeys, [Key]) then {"known", null}
        else if List.Contains(LockedMonths, Date.ToText([Date], "yyyy-MM", "en-US")) then {"problem", "The month is locked and this line is new"}
        else {"ok", null}),
    Split = Table.AddColumn(Table.AddColumn(Table.RemoveColumns(Judged, {"Status", "Why", "Key", "Key2", "First"}), "Status", each [Judge]{0}, type text), "Why", each [Judge]{1}, type text),
    Sorted = Table.Buffer(Table.Sort(Table.RemoveColumns(Split, {"Judge"}), {"Line"})),

    // The spelling that is used most often wins.
    Spelling = (column) =>
        let
            count = Table.Group(Table.AddColumn(Table.SelectRows(Sorted, each [Status] = "ok"), "Low", each Text.Lower(Record.Field(_, column)), type text), {"Low", column}, {{"N", Table.RowCount, type number}}),
            best = Table.Group(count, {"Low"}, {{"Best", (t) => Record.Field(Table.Sort(t, {{"N", Order.Descending}, {column, Order.Descending}}){0}, column), type text}})
        in if Table.IsEmpty(best) then [] else Record.FromList(best[Best], best[Low]),
    Channels = Spelling("Channel"),
    Products = Spelling("Product"),
    Named = Table.TransformColumns(Sorted, {{"Channel", each Record.FieldOrDefault(Channels, Text.Lower(_), _), type text}, {"Product", each Record.FieldOrDefault(Products, Text.Lower(_), _), type text}}),
    Nothing = #table(Type, {{0, "problem", "These columns are missing in ""Raw data"": " & Text.Combine(Closest, ", "), "", null, "", "", "", "", null, null, null, null, null}})
in
    if HeadLine < 0 then Nothing else Named
