"""Curate a realistic Oracle sample dataset with Medium Scale (~2,500 total rows).

Scale:
- 170 customers (160 active + 10 adversarial zero-order accounts)
- 800 orders (across customers 1-160)
- 1,604 order items (matching line items)
Total rows: 2,574 rows (~2,500 rows)
"""

from pathlib import Path
import re

DATA_RAW = Path("data_raw")
SCHEMAS_DIR = Path("schemas")
DATA_DIR = Path("data")

SCHEMAS_DIR.mkdir(exist_ok=True)
DATA_DIR.mkdir(exist_ok=True)

MONTH_MAP = {
    "JAN": "01", "FEB": "02", "MAR": "03", "APR": "04", "MAY": "05", "JUN": "06",
    "JUL": "07", "AUG": "08", "SEP": "09", "OCT": "10", "NOV": "11", "DEC": "12"
}

def parse_oracle_timestamp(ts_str: str) -> str:
    """Convert Oracle timestamp '04-FEB-2021 13.20.22.245676861' to ISO '2021-02-04 13:20:22.245'."""
    parts = ts_str.split()
    date_part, time_part = parts[0], parts[1]
    day, mon, year = date_part.split("-")
    mon_num = MONTH_MAP.get(mon.upper(), "01")
    time_sub = time_part.split(".")
    hh = time_sub[0]
    mi = time_sub[1]
    ss = time_sub[2]
    frac = time_sub[3][:3] if len(time_sub) > 3 else "000"
    return f"{year}-{mon_num}-{day} {hh}:{mi}:{ss}.{frac}"

def main():
    content = (DATA_RAW / "co_populate.sql").read_text(encoding="utf-8", errors="ignore")

    # 1. 160 Active Customers + 10 Adversarial Inactive Customers = 170 Customers
    cust_lines = [l.strip() for l in content.splitlines() if l.strip().startswith("INSERT INTO customers")]
    active_cust_lines = cust_lines[:160]
    allowed_cust_ids = set(range(1, 161))
    
    # 2. Extract ~800 Orders for customers 1-160
    order_lines = [l.strip() for l in content.splitlines() if l.strip().startswith("INSERT INTO orders")]
    
    target_orders = []
    selected_order_ids = set()
    for l in order_lines:
        m = re.search(r"VALUES \((\d+),TO_TIMESTAMP\('([^']+)',\s*'[^']+'\),(\d+),(\d+),'([^']*)'\);", l)
        if m:
            oid = int(m.group(1))
            otms_str = m.group(2)
            cid = int(m.group(3))
            sid = int(m.group(4))
            status = m.group(5)
            if cid in allowed_cust_ids and len(target_orders) < 800:
                iso_ts = parse_oracle_timestamp(otms_str)
                target_orders.append((oid, iso_ts, cid, sid, status))
                selected_order_ids.add(oid)

    # 3. Extract Order Items for these 800 orders (~1,600 items)
    item_lines = [l.strip() for l in content.splitlines() if l.strip().startswith("INSERT INTO order_items")]
    target_items = []
    for l in item_lines:
        m = re.search(r"VALUES \((\d+),(\d+),(\d+),(\d+(?:\.\d+)?),(\d+),([^)]+)\);", l)
        if m:
            oid = int(m.group(1))
            lid = int(m.group(2))
            pid = int(m.group(3))
            price = float(m.group(4))
            qty = int(m.group(5))
            if oid in selected_order_ids:
                surcharge = round(max(1.00, price * qty * 0.025), 2)
                target_items.append((oid, lid, pid, price, qty, surcharge))

    # Target DDL (Postgres / DuckDB)
    target_schema_sql = """-- Target PostgreSQL Schema
CREATE TABLE customers (
    customer_id BIGINT PRIMARY KEY,
    email_address VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL
);

CREATE TABLE orders (
    order_id BIGINT PRIMARY KEY,
    ordered_at TIMESTAMP NOT NULL,
    customer_id BIGINT NOT NULL,
    store_id BIGINT NOT NULL,
    order_status VARCHAR(20)
);

CREATE TABLE order_items (
    order_id BIGINT NOT NULL,
    line_item_id BIGINT NOT NULL,
    product_id BIGINT NOT NULL,
    unit_price NUMERIC(10, 2) NOT NULL,
    quantity INTEGER NOT NULL,
    surcharge_amount NUMERIC(8, 2),
    PRIMARY KEY (order_id, line_item_id)
);
"""
    (SCHEMAS_DIR / "target_schema.sql").write_text(target_schema_sql, encoding="utf-8")

    # Legacy DDL (Oracle 11g/19c)
    legacy_schema_sql = """-- Legacy Oracle Schema
CREATE TABLE CUSTOMERS (
    CUSTOMER_ID NUMBER PRIMARY KEY,
    EMAIL_ADDRESS VARCHAR2(255) NOT NULL,
    FULL_NAME VARCHAR2(255) NOT NULL
);

CREATE TABLE ORDERS (
    ORDER_ID NUMBER PRIMARY KEY,
    ORDER_TMS TIMESTAMP NOT NULL,
    CUSTOMER_ID NUMBER NOT NULL,
    STORE_ID NUMBER NOT NULL,
    ORDER_STATUS VARCHAR2(20)
);

CREATE TABLE ORDER_ITEMS (
    ORDER_ID NUMBER NOT NULL,
    LINE_ITEM_ID NUMBER NOT NULL,
    PRODUCT_ID NUMBER NOT NULL,
    UNIT_PRICE NUMBER(10, 2) NOT NULL,
    QUANTITY NUMBER NOT NULL,
    SURCHARGE_AMT NUMBER(8, 2),
    PRIMARY KEY (ORDER_ID, LINE_ITEM_ID)
);
"""
    (SCHEMAS_DIR / "legacy_schema.sql").write_text(legacy_schema_sql, encoding="utf-8")

    # Generate Target Seed SQL (for DuckDB / Postgres)
    seed_lines = []
    
    # Active customers 1-160
    for l in active_cust_lines:
        m = re.search(r"VALUES \((\d+),'([^']+)','([^']+)'\);", l)
        if m:
            cid, email, name = m.group(1), m.group(2), m.group(3)
            seed_lines.append(f"INSERT INTO customers (customer_id, email_address, full_name) VALUES ({cid}, '{email}', '{name}');")

    # 10 Adversarial Inactive Customers 161-170 (ZERO placed orders)
    inactive_names = [
        ("dormant.alex@example.com", "Alex Dormant"),
        ("zero.beth@example.com", "Beth Inactive"),
        ("churn.carl@example.com", "Carl Churned"),
        ("quiet.dana@example.com", "Dana Quiet"),
        ("ghost.eric@example.com", "Eric Ghost"),
        ("idle.fiona@example.com", "Fiona Idle"),
        ("silent.george@example.com", "George Silent"),
        ("sleepy.helen@example.com", "Helen Sleepy"),
        ("blank.ian@example.com", "Ian Blank"),
        ("void.julia@example.com", "Julia Void"),
    ]
    for i, (email, name) in enumerate(inactive_names, start=161):
        seed_lines.append(f"INSERT INTO customers (customer_id, email_address, full_name) VALUES ({i}, '{email}', '{name}');")

    # Orders (including adversarial cases)
    # Adversarial: order #6 has empty string status ''
    # Adversarial: order #11 has quarter boundary 2021-06-30 23:59:59
    for i, (oid, iso_ts, cid, sid, status) in enumerate(target_orders):
        if i == 5:
            status_val = "''"  # Empty string to test Oracle NULL trap
        elif i == 10:
            iso_ts = "2021-06-30 23:59:59.000"
            status_val = f"'{status}'"
        else:
            status_val = f"'{status}'"
        seed_lines.append(f"INSERT INTO orders (order_id, ordered_at, customer_id, store_id, order_status) VALUES ({oid}, TIMESTAMP '{iso_ts}', {cid}, {sid}, {status_val});")

    # Order items
    for oid, lid, pid, price, qty, sur in target_items:
        seed_lines.append(f"INSERT INTO order_items (order_id, line_item_id, product_id, unit_price, quantity, surcharge_amount) VALUES ({oid}, {lid}, {pid}, {price:.2f}, {qty}, {sur:.2f});")

    (DATA_DIR / "seed_target.sql").write_text("\n".join(seed_lines), encoding="utf-8")

    total_rows = len(active_cust_lines) + len(inactive_names) + len(target_orders) + len(target_items)
    print("Successfully generated Medium Scale dataset:")
    print(f"  - customers: {len(active_cust_lines) + len(inactive_names)} rows (160 active + 10 adversarial inactive)")
    print(f"  - orders: {len(target_orders)} rows")
    print(f"  - order_items: {len(target_items)} rows")
    print(f"  - TOTAL ROWS: {total_rows}")

if __name__ == "__main__":
    main()
