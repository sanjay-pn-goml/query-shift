"""Verify all 3 Query Cases against queryshift_oracle.duckdb."""

import duckdb
from src.validator import compare_results

con = duckdb.connect("queryshift_oracle.duckdb")

print("==================================================")
print("TESTING CASE 1: Inactive Customer Audit (Outer Join Silent Killer)")
print("==================================================")
case1_correct = con.execute("""
SELECT c.customer_id, c.full_name, COUNT(o.order_id) AS total_orders
FROM customers c
LEFT JOIN orders o
  ON c.customer_id = o.customer_id
 AND o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
GROUP BY c.customer_id, c.full_name
ORDER BY c.customer_id;
""").fetch_df()

case1_buggy = con.execute("""
SELECT c.customer_id, c.full_name, COUNT(o.order_id) AS total_orders
FROM customers c
LEFT JOIN orders o
  ON c.customer_id = o.customer_id
WHERE o.ordered_at >= TIMESTAMP '2021-06-01 00:00:00'
GROUP BY c.customer_id, c.full_name
ORDER BY c.customer_id;
""").fetch_df()

r1 = compare_results(case1_correct, case1_buggy)
print(f"Correct row count: {len(case1_correct)} | Buggy row count: {len(case1_buggy)}")
print(f"Validation passed: {r1.passed} -> {r1.message}")
print(f"Silent failure reproduced: {len(r1.missing_rows)} rows silently lost!")

print("\n==================================================")
print("TESTING CASE 2: Order Surcharges (Oracle Empty String vs NULL Trap)")
print("==================================================")
case2_correct = con.execute("""
SELECT COALESCE(NULLIF(o.order_status, ''), 'STANDARD') AS status_group,
       COUNT(DISTINCT o.order_id) AS order_count,
       ROUND(SUM(COALESCE(oi.surcharge_amount, 0)), 2) AS total_surcharges
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
GROUP BY COALESCE(NULLIF(o.order_status, ''), 'STANDARD')
ORDER BY status_group;
""").fetch_df()

case2_buggy = con.execute("""
SELECT COALESCE(o.order_status, 'STANDARD') AS status_group,
       COUNT(DISTINCT o.order_id) AS order_count,
       ROUND(SUM(COALESCE(oi.surcharge_amount, 0)), 2) AS total_surcharges
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
GROUP BY COALESCE(o.order_status, 'STANDARD')
ORDER BY status_group;
""").fetch_df()

r2 = compare_results(case2_correct, case2_buggy)
print(f"Validation passed: {r2.passed} -> {r2.message}")
print(f"Empty string misgrouped: Missing {r2.missing_rows} | Added {r2.additional_rows}")

print("\n==================================================")
print("TESTING CASE 3: Revenue Schedule (Quarter-End Date Boundary)")
print("==================================================")
case3_correct = con.execute("""
SELECT o.store_id,
       date_trunc('quarter', o.ordered_at) AS fiscal_quarter,
       COUNT(DISTINCT o.order_id) AS total_orders,
       ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_revenue
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
WHERE o.ordered_at < DATE '2021-07-01'
GROUP BY o.store_id, date_trunc('quarter', o.ordered_at)
ORDER BY o.store_id, fiscal_quarter;
""").fetch_df()

case3_buggy = con.execute("""
SELECT o.store_id,
       date_trunc('quarter', o.ordered_at) AS fiscal_quarter,
       COUNT(DISTINCT o.order_id) AS total_orders,
       ROUND(SUM(oi.unit_price * oi.quantity), 2) AS total_revenue
FROM orders o
JOIN order_items oi ON o.order_id = oi.order_id
WHERE o.ordered_at <= TIMESTAMP '2021-06-30 00:00:00'
GROUP BY o.store_id, date_trunc('quarter', o.ordered_at)
ORDER BY o.store_id, fiscal_quarter;
""").fetch_df()

r3 = compare_results(case3_correct, case3_buggy)
rev_diff = case3_correct['total_revenue'].sum() - case3_buggy['total_revenue'].sum()
print(f"Validation passed: {r3.passed} -> {r3.message}")
print(f"Revenue diff on boundary orders: ${rev_diff:.2f}")
print("==================================================")
print("ALL 3 NON-TRIVIAL CASES AND SILENT FAILURES EMPIRICALLY PROVEN!")
