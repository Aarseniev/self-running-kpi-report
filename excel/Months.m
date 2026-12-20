// One line for each month from the first to the last one, also for months without a sale.
let
    Rows = Table.Buffer(Sales),
    Money = (n) => Number.Round(n, 2, RoundingMode.AwayFromZero),
    Sum = (l) => if List.IsEmpty(l) then 0 else Money(List.Sum(l)),
    From = List.Min(Rows[Month]), To = List.Max(Rows[Month]),
    All = if From = null then {} else List.Generate(() => From, each _ <= To, each Date.AddMonths(_, 1)),
    FirstBuy = Table.Group(Table.SelectRows(Rows, each [Quantity] > 0 and [Customer] <> ""), {"Customer"}, {{"First", each List.Min([Month]), type date}}),
    One = (month) =>
        let
            own = Table.SelectRows(Rows, each [Month] = month),
            sold = Table.SelectRows(own, each [Quantity] > 0),
            revenue = Sum(own[Revenue]), sales = Sum(sold[Revenue]), refunds = Money(sales - revenue),
            orders = List.Count(List.Distinct(sold[Order])),
            people = List.Distinct(List.Select(sold[Customer], each _ <> "")),
            costed = not Table.IsEmpty(own) and not List.Contains(own[Cost], null),
            cost = if costed then List.Sum(Table.TransformRows(own, each [Quantity] * [Cost])) else null
        in
            {month, revenue, orders, if orders = 0 then 0 else Money(sales / orders), if Table.IsEmpty(sold) then 0 else List.Sum(sold[Quantity]), refunds, if sales = 0 then 0 else refunds / sales,
             if costed and revenue <> 0 then (revenue - cost) / revenue else null, List.Count(people), Table.RowCount(Table.SelectRows(FirstBuy, each [First] = month))}
in
    #table(type table [Month = date, Revenue = number, Orders = number, Average order = number, Units = number, Refunds = number, Refund share = number, Gross margin = number, Customers = number, New customers = number], List.Transform(All, One))
