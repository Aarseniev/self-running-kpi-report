// Locked months from the archive and the open months from "Raw data" together.
let
    Types = {{"Date", type date}, {"Order", type text}, {"Channel", type text}, {"Product", type text}, {"Customer", type text}, {"Quantity", type number}, {"Price", type number}, {"Discount", type number}, {"Cost", type number}, {"Revenue", type number}},
    Both = Table.Combine({Table.TransformColumnTypes(Stored, Types), Clean}),
    Filled = Table.ReplaceValue(Both, null, "", Replacer.ReplaceValue, {"Customer"})
in
    Table.AddColumn(Filled, "Month", each Date.StartOfMonth([Date]), type date)
