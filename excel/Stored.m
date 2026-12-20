// The rows of the locked months. On its own, because Power Query does not let one step read a table and use another query.
Table.SelectRows(Excel.CurrentWorkbook(){[Name = "Archive"]}[Content], each [Order] <> null)
