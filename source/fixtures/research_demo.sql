CREATE DATABASE IF NOT EXISTS research_demo CHARACTER SET utf8mb4;
USE research_demo;

CREATE TABLE IF NOT EXISTS campaign_summary (
    product_code VARCHAR(16) PRIMARY KEY,
    visits INT NOT NULL,
    orders_count INT NOT NULL,
    refunds_count INT NOT NULL
);

INSERT IGNORE INTO campaign_summary VALUES ('DEMO-A', 1200, 120, 6);
