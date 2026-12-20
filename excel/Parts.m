// Revenue for each month, by channel and by product.
let
    By = (column, kind) => Table.AddColumn(Table.RenameColumns(Table.Group(Sales, {"Month", column}, {{"Revenue", each Number.Round(List.Sum([Revenue]), 2, RoundingMode.AwayFromZero), type number}}), {{column, "Name"}}), "Kind", each kind, type text)
in
    Table.Combine({By("Channel", "channel"), By("Product", "product")})
