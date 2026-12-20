// The lines that could not be used, and why.
Table.RenameColumns(Table.SelectColumns(Table.SelectRows(Read, each [Status] = "problem"), {"Line", "Why", "Text"}), {{"Line", "Line in Raw data"}, {"Why", "Why it was not used"}, {"Text", "The line"}})
