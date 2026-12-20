// The clean lines of "Raw data".
Table.SelectColumns(Table.SelectRows(Read, each [Status] = "ok"), {"Date", "Order", "Channel", "Product", "Customer", "Quantity", "Price", "Discount", "Cost", "Revenue"})
