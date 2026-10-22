-- Target PostgreSQL Schema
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
