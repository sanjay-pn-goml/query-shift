SELECT c.customer_id,
       c.customer_name,
       COALESCE(SUM(o.amount), 0) AS revenue
FROM customers AS c
LEFT JOIN orders AS o
  ON c.customer_id = o.customer_id
 AND o.ordered_at >= DATE '2026-01-01'
GROUP BY c.customer_id, c.customer_name
ORDER BY c.customer_id;
