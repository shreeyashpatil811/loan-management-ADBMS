# Existing MySQL database setup

The LMS backend is Flask/Python (`server.py`) using `mysql-connector-python`. It connects to the existing MySQL 8.0 database; it does not create, drop, truncate, or migrate databases or tables. Do not run `loan_management.sql` against this database.

## Database inspected

The local MySQL server reports version 8.0.46 at `127.0.0.1:3307`. The existing database is `loan_management`; it contains:

| Table | Existing rows | Primary key | Foreign keys |
| --- | ---: | --- | --- |
| `customers` | 23 | `id` | — |
| `loan_types` | 9 | `id` | — |
| `loans` | 27 | `id` | `customer_id` → `customers.id`; `loan_type_id` → `loan_types.id` |
| `payments` | 28 | `id` | `customer_id` → `customers.id` |
| `documents` | 20 | `id` | `customer_id` → `customers.id` |

Inspected columns:

- `customers`: `id`, `name`, `email`, `phone`, `date_of_birth`, `address`, `status`, `created_at`
- `loan_types`: `id`, `name`, `interest_rate`, `max_amount`, `description`
- `loans`: `id`, `customer_id`, `loan_type_id`, `amount`, `application_date`, `status`
- `payments`: `id`, `payment_code`, `customer_id`, `loan_id`, `amount`, `payment_date`, `method`, `status`
- `documents`: `id`, `customer_id`, `document_type`, `file_name`, `uploaded_at`

The existing schema uses `customers.name`, `loan_types.name`, and `loans.amount`. Payments store their loan reference as text (for example `L001`), with no foreign key to `loans`. Documents belong to a customer, not a loan, and the schema has no document verification-status or loan-term columns. The API maps the existing fields to the LMS response shape and does not invent or persist values for columns the database does not have. Payment references that do not match an existing loan ID remain unassigned to loan-level totals.

The frontend shows controls required by the existing schema, such as customer date of birth and payment method. Controls for unsupported database fields are disabled, and untracked document fields are shown as such.

## Verify and run

To inspect the database in the MySQL 8.0 command-line client:

```powershell
mysql --host=127.0.0.1 --port=3307 --user=root --password loan_management
```

Enter the password at the prompt, then run `SHOW TABLES;` and `exit`. Do not share the password or put it in source control.

Install backend dependencies if needed:

```powershell
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Start the app from the project directory. `start.ps1` prompts locally for the MySQL password, checks that the existing tables and required columns are available, and then starts Flask:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\start.ps1
```

The MySQL host, port, database name, and username default to `127.0.0.1`, `3307`, `loan_management`, and `root`. `start.ps1` honors the `LOAN_DB_HOST`, `LOAN_DB_PORT`, `LOAN_DB_NAME`, and `LOAN_DB_USER` environment variables when set. It prompts for the password unless `LOAN_DB_PASSWORD` is supplied for that process; do not put passwords in source control.

Open the app in a second terminal:

```powershell
Start-Process 'http://127.0.0.1:5000/login.html'
```

The SQLite database remains available for local development by setting `$env:LOAN_DB_TYPE = 'sqlite'` before running `start.ps1`. Do not open the frontend as a `file://` page; use the Flask URL so requests reach the backend.
