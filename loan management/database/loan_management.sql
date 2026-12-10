CREATE DATABASE IF NOT EXISTS loan_management
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE loan_management;

CREATE TABLE IF NOT EXISTS customers (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_name VARCHAR(150) NOT NULL,
  phone VARCHAR(40),
  email VARCHAR(254) NOT NULL UNIQUE,
  address VARCHAR(500)
);

CREATE TABLE IF NOT EXISTS loan_types (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  type_name VARCHAR(100) NOT NULL UNIQUE,
  interest_rate DECIMAL(7, 3) NOT NULL CHECK (interest_rate >= 0),
  max_amount DECIMAL(15, 2) NOT NULL CHECK (max_amount > 0)
);

CREATE TABLE IF NOT EXISTS loans (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_id BIGINT NOT NULL,
  loan_type_id BIGINT NOT NULL,
  loan_amount DECIMAL(15, 2) NOT NULL CHECK (loan_amount > 0),
  application_date DATE NOT NULL,
  status ENUM('Pending', 'Approved', 'Rejected', 'Paid') NOT NULL DEFAULT 'Pending',
  loan_term INT NOT NULL CHECK (loan_term > 0),
  CONSTRAINT fk_loans_customer FOREIGN KEY (customer_id)
    REFERENCES customers(id) ON DELETE RESTRICT,
  CONSTRAINT fk_loans_type FOREIGN KEY (loan_type_id)
    REFERENCES loan_types(id) ON DELETE RESTRICT,
  INDEX idx_loans_customer (customer_id),
  INDEX idx_loans_type (loan_type_id)
);

CREATE TABLE IF NOT EXISTS payments (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  loan_id BIGINT NOT NULL,
  payment_date DATE NOT NULL,
  amount DECIMAL(15, 2) NOT NULL CHECK (amount > 0),
  payment_status VARCHAR(40) NOT NULL DEFAULT 'Completed',
  CONSTRAINT fk_payments_loan FOREIGN KEY (loan_id)
    REFERENCES loans(id) ON DELETE CASCADE,
  INDEX idx_payments_loan (loan_id)
);

CREATE TABLE IF NOT EXISTS documents (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  loan_id BIGINT NOT NULL,
  document_type VARCHAR(100) NOT NULL,
  submitted_date DATE NOT NULL,
  verification_status VARCHAR(40) NOT NULL DEFAULT 'Pending',
  CONSTRAINT fk_documents_loan FOREIGN KEY (loan_id)
    REFERENCES loans(id) ON DELETE CASCADE,
  INDEX idx_documents_loan (loan_id)
);

INSERT IGNORE INTO loan_types (type_name, interest_rate, max_amount) VALUES
  ('Personal Loan', 12.0, 50000),
  ('Home Loan', 7.5, 500000),
  ('Car Loan', 9.0, 100000),
  ('Education Loan', 6.5, 200000),
  ('Business Loan', 14.0, 300000);