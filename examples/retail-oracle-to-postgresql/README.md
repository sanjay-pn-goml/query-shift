# Optional retail harness example

This small example demonstrates the reusable local validation workflow. It is
not a required hackathon use case and is intentionally much smaller than an
eligible final submission.

The legacy Oracle query should retain customers with no qualifying orders. A
naive translation that puts the order-date predicate in `WHERE` silently drops
those customers. The example translation keeps the predicate in the `LEFT
JOIN`.
