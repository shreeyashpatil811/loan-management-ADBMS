import logging
import os
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import unquote, urlparse

import mysql.connector
from flask import Flask, jsonify, redirect, request, send_from_directory
from mysql.connector import Error as MySQLError


ROOT = Path(__file__).resolve().parent
TABLES = {
    "customers": ("customer_name", "phone", "email", "address"),
    "loan_types": ("type_name", "interest_rate", "max_amount"),
    "loans": (
        "customer_id",
        "loan_type_id",
        "loan_amount",
        "application_date",
        "status",
        "loan_term",
    ),
    "payments": ("loan_id", "payment_date", "amount", "payment_status"),
    "documents": (
        "loan_id",
        "document_type",
        "submitted_date",
        "verification_status",
    ),
}
MYSQL_TABLES = {
    "customers": ("name", "email", "phone", "date_of_birth", "address"),
    "loan_types": ("name", "interest_rate", "max_amount"),
    "loans": ("customer_id", "loan_type_id", "amount", "application_date", "status"),
    "payments": (
        "payment_code",
        "customer_id",
        "loan_id",
        "amount",
        "payment_date",
        "method",
        "status",
    ),
    "documents": ("customer_id", "document_type", "file_name", "uploaded_at"),
}
API_COLUMN_ALIASES = {
    "customers": {"customer_name": "name"},
    "loan_types": {"type_name": "name"},
    "loans": {"loan_amount": "amount"},
    "payments": {"payment_status": "status"},
    "documents": {"submitted_date": "uploaded_at"},
}
MYSQL_REQUIRED_FIELDS = {
    "customers": ("customer_name", "email", "phone", "date_of_birth"),
    "loan_types": ("type_name", "interest_rate", "max_amount"),
    "loans": ("customer_id", "loan_type_id", "loan_amount", "application_date"),
    "documents": ("customer_id", "document_type", "file_name", "submitted_date"),
}
STATIC_FILES = {"login.html", "index.html", "style.css", "app.js", "auth.js", "mysql-db.js"}


def database_config():
    jdbc_url = os.getenv("LOAN_DB_URL", "")
    if jdbc_url.startswith("jdbc:"):
        parsed_url = urlparse(jdbc_url.removeprefix("jdbc:"))
        url_host = parsed_url.hostname
        url_port = parsed_url.port
        url_database = unquote(parsed_url.path.lstrip("/"))
    else:
        url_host = None
        url_port = None
        url_database = None

    return {
        "host": os.getenv("LOAN_DB_HOST", url_host or "localhost"),
        "port": int(os.getenv("LOAN_DB_PORT", str(url_port or 3307))),
        "database": os.getenv("LOAN_DB_NAME", url_database or "loan_management"),
        "user": os.getenv("LOAN_DB_USER", "root"),
        "password": os.getenv("LOAN_DB_PASSWORD", ""),
    }


def sqlite_database_path():
    return os.getenv("LOAN_DB_PATH", str(ROOT / "loan_management.db"))


def is_sqlite_connection(connection):
    return isinstance(connection, sqlite3.Connection)


def row_cursor(connection):
    if is_sqlite_connection(connection):
        return connection.cursor()
    return connection.cursor(dictionary=True)


def placeholder(value):
    return "?" if is_sqlite_connection(value) else "%s"


def json_row(row):
    if row is None:
        return None
    if isinstance(row, sqlite3.Row):
        row_dict = {key: row[key] for key in row.keys()}
    else:
        row_dict = dict(row.items())

    return {
        key: value.isoformat() if isinstance(value, (date, datetime))
        else float(value) if isinstance(value, Decimal)
        else value
        for key, value in row_dict.items()
    }


def api_row(table, row):
    normalized = json_row(row)
    if normalized is None:
        return None

    for api_column, database_column in API_COLUMN_ALIASES.get(table, {}).items():
        if api_column not in normalized and database_column in normalized:
            normalized[api_column] = normalized[database_column]
    if table == "loans":
        normalized.setdefault("loan_term", None)
    if table == "documents":
        normalized.setdefault("loan_id", None)
        normalized.setdefault("verification_status", None)
    return normalized


def table_columns(connection, table):
    return MYSQL_TABLES[table] if not is_sqlite_connection(connection) else TABLES[table]


def api_input_column(connection, table, column):
    if is_sqlite_connection(connection):
        return column
    return API_COLUMN_ALIASES.get(table, {}).get(column, column)


def mysql_loan_reference(loan_id):
    return f"L{int(loan_id):03d}"


def database_metadata(connection):
    columns = {}
    required = {}
    foreign_keys = {}
    cursor = row_cursor(connection)
    try:
        if is_sqlite_connection(connection):
            for table in TABLES:
                cursor.execute(f"PRAGMA table_info(`{table}`)")
                rows = cursor.fetchall()
                columns[table] = [row["name"] for row in rows]
                required[table] = {
                    row["name"]: bool(row["notnull"]) and row["dflt_value"] is None
                    for row in rows
                }
                cursor.execute(f"PRAGMA foreign_key_list(`{table}`)")
                foreign_keys[table] = [
                    {
                        "column": row["from"],
                        "references_table": row["table"],
                        "references_column": row["to"],
                    }
                    for row in cursor.fetchall()
                ]
        else:
            config = database_config()
            cursor.execute(
                "SELECT TABLE_NAME, COLUMN_NAME, IS_NULLABLE, COLUMN_DEFAULT, COLUMN_KEY "
                "FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = %s "
                "ORDER BY TABLE_NAME, ORDINAL_POSITION",
                (config["database"],),
            )
            for row in cursor.fetchall():
                columns.setdefault(row["TABLE_NAME"], []).append(row["COLUMN_NAME"])
                required.setdefault(row["TABLE_NAME"], {})[row["COLUMN_NAME"]] = (
                    row["IS_NULLABLE"] == "NO" and row["COLUMN_DEFAULT"] is None
                )
            cursor.execute(
                "SELECT TABLE_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME "
                "FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = %s "
                "AND REFERENCED_TABLE_NAME IS NOT NULL ORDER BY TABLE_NAME, CONSTRAINT_NAME",
                (config["database"],),
            )
            for row in cursor.fetchall():
                foreign_keys.setdefault(row["TABLE_NAME"], []).append(
                    {
                        "column": row["COLUMN_NAME"],
                        "references_table": row["REFERENCED_TABLE_NAME"],
                        "references_column": row["REFERENCED_COLUMN_NAME"],
                    }
                )

        payment_status_column = (
            "payment_status" if is_sqlite_connection(connection) else "status"
        )
        cursor.execute(
            f"SELECT DISTINCT `{payment_status_column}` AS status FROM payments "
            f"WHERE `{payment_status_column}` IS NOT NULL ORDER BY `{payment_status_column}`"
        )
        payment_statuses = [row["status"] for row in cursor.fetchall()]
    finally:
        cursor.close()

    capabilities = {
        "customer_date_of_birth": "date_of_birth" in columns.get("customers", []),
        "customer_date_of_birth_required": required.get("customers", {}).get("date_of_birth", False),
        "customer_phone_required": required.get("customers", {}).get("phone", False),
        "loan_term": "loan_term" in columns.get("loans", []),
        "payment_method": "method" in columns.get("payments", []),
        "document_customer_id": "customer_id" in columns.get("documents", []),
        "document_file_name": "file_name" in columns.get("documents", []),
        "document_loan_id": "loan_id" in columns.get("documents", []),
        "document_verification_status": "verification_status" in columns.get("documents", []),
        "payment_statuses": payment_statuses or ["Completed", "Pending", "Failed"],
    }
    schema = [
        {
            "name": table,
            "columns": columns.get(table, []),
            "foreign_keys": foreign_keys.get(table, []),
        }
        for table in TABLES
    ]
    return capabilities, schema


@contextmanager
def database_connection():
    backend = os.getenv("LOAN_DB_TYPE", "mysql").strip().lower() or "mysql"

    if backend == "sqlite":
        path = Path(sqlite_database_path())
        if not path.exists():
            raise sqlite3.OperationalError(f"SQLite database does not exist: {path}")
        connection = sqlite3.connect(path)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise
        finally:
            connection.close()
        return

    config = database_config()
    if not config["user"]:
        raise MySQLError(msg="LOAN_DB_USER is required for a MySQL connection.", errno=1045)
    if not config["password"]:
        raise MySQLError(msg="LOAN_DB_PASSWORD is required for a MySQL connection.", errno=1045)
    connection = mysql.connector.connect(**config)
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


app = Flask(__name__)


@app.get("/")
def home():
    return redirect("/login.html")


@app.get("/<path:filename>")
def frontend_file(filename):
    if filename not in STATIC_FILES:
        return jsonify(error="File not found."), 404
    return send_from_directory(ROOT, filename)


@app.get("/api/data")
def get_data():
    data = {}
    with database_connection() as connection:
        for table in TABLES:
            cursor = row_cursor(connection)
            try:
                cursor.execute(f"SELECT * FROM `{table}` ORDER BY id")
                data[table] = [api_row(table, row) for row in cursor.fetchall()]
            finally:
                cursor.close()
        data["capabilities"], data["schema"] = database_metadata(connection)
    return jsonify(data)


@app.post("/api/<table>")
def insert_record(table):
    if table not in TABLES:
        return jsonify(error="Table not found."), 404

    record = request.get_json(silent=True)
    if not isinstance(record, dict):
        return jsonify(error="A JSON record is required."), 400

    with database_connection() as connection:
        columns = table_columns(connection, table)
        input_aliases = {} if is_sqlite_connection(connection) else API_COLUMN_ALIASES.get(table, {})
        supported_fields = set(columns) | set(input_aliases)
        unsupported_fields = sorted(set(record) - supported_fields)
        if unsupported_fields:
            return jsonify(
                error="Unsupported field(s) for the existing database schema: "
                + ", ".join(unsupported_fields)
            ), 400

        if not is_sqlite_connection(connection):
            missing_fields = [
                field for field in MYSQL_REQUIRED_FIELDS.get(table, ())
                if record.get(field, record.get(api_input_column(connection, table, field))) in (None, "")
            ]
            if missing_fields:
                return jsonify(
                    error="Required by the existing database schema: "
                    + ", ".join(missing_fields)
                ), 400

        fields = [
            (api_input_column(connection, table, column), value)
            for column, value in record.items()
        ]
        if not fields:
            return jsonify(error="Record has no supported fields."), 400

        cursor = row_cursor(connection)
        try:
            placeholder_sql = ", ".join("?" if is_sqlite_connection(connection) else "%s" for _ in fields)
            field_sql = ", ".join(f"`{field}`" for field, _ in fields)
            cursor.execute(
                f"INSERT INTO `{table}` ({field_sql}) VALUES ({placeholder_sql})",
                tuple(value for _, value in fields),
            )
            record_id = cursor.lastrowid
            id_placeholder = "?" if is_sqlite_connection(connection) else "%s"
            cursor.execute(f"SELECT * FROM `{table}` WHERE id = {id_placeholder}", (record_id,))
            saved = cursor.fetchone()
        finally:
            cursor.close()
    return jsonify(api_row(table, saved)), 201


@app.put("/api/<table>/<int:record_id>")
def update_record(table, record_id):
    if table not in TABLES:
        return jsonify(error="Table not found."), 404

    record = request.get_json(silent=True)
    if not isinstance(record, dict):
        return jsonify(error="A JSON record is required."), 400

    with database_connection() as connection:
        columns = table_columns(connection, table)
        input_aliases = {} if is_sqlite_connection(connection) else API_COLUMN_ALIASES.get(table, {})
        supported_fields = set(columns) | set(input_aliases)
        unsupported_fields = sorted(set(record) - supported_fields)
        if unsupported_fields:
            return jsonify(
                error="Unsupported field(s) for the existing database schema: "
                + ", ".join(unsupported_fields)
            ), 400

        fields = [
            (api_input_column(connection, table, column), value)
            for column, value in record.items()
        ]
        if not fields:
            return jsonify(error="Record has no supported fields."), 400

        cursor = row_cursor(connection)
        try:
            assignment_sql = ", ".join(f"`{field}` = ?" if is_sqlite_connection(connection) else f"`{field}` = %s" for field, _ in fields)
            id_placeholder = "?" if is_sqlite_connection(connection) else "%s"
            cursor.execute(
                f"UPDATE `{table}` SET {assignment_sql} WHERE id = {id_placeholder}",
                tuple(value for _, value in fields) + (record_id,),
            )
            if cursor.rowcount == 0:
                cursor.execute(f"SELECT * FROM `{table}` WHERE id = {id_placeholder}", (record_id,))
                if cursor.fetchone() is None:
                    return jsonify(error="Record not found."), 404
            cursor.execute(f"SELECT * FROM `{table}` WHERE id = {id_placeholder}", (record_id,))
            saved = cursor.fetchone()
        finally:
            cursor.close()
    return jsonify(api_row(table, saved))


@app.delete("/api/<table>/<int:record_id>")
def delete_record(table, record_id):
    if table not in TABLES:
        return jsonify(error="Table not found."), 404

    with database_connection() as connection:
        cursor = row_cursor(connection)
        try:
            id_placeholder = "?" if is_sqlite_connection(connection) else "%s"
            if table == "loans" and not is_sqlite_connection(connection):
                cursor.execute(
                    "SELECT COUNT(*) AS count FROM payments WHERE LOWER(loan_id) = LOWER(%s)",
                    (mysql_loan_reference(record_id),),
                )
                if cursor.fetchone()["count"]:
                    return jsonify(
                        error="This loan has payment records in the existing database and cannot be deleted."
                    ), 409
            cursor.execute(f"DELETE FROM `{table}` WHERE id = {id_placeholder}", (record_id,))
            if cursor.rowcount == 0:
                return jsonify(error="Record not found."), 404
        finally:
            cursor.close()
    return "", 204


@app.post("/api/payments/add")
def add_payment():
    record = request.get_json(silent=True)
    if not isinstance(record, dict):
        return jsonify(error="A JSON payment is required."), 400

    try:
        loan_id = int(record["loan_id"])
        amount = float(record["amount"])
    except (KeyError, TypeError, ValueError):
        return jsonify(error="A valid loan_id and amount are required."), 400
    if amount <= 0:
        return jsonify(error="Payment amount must be greater than zero."), 400

    payment_status = record.get("payment_status", "Paid")
    if payment_status not in ("Paid", "Pending", "Completed", "Failed"):
        return jsonify(error="Unsupported payment status."), 400

    connection = None
    try:
        with database_connection() as connection:
            cursor = row_cursor(connection)
            try:
                if is_sqlite_connection(connection):
                    connection.execute("BEGIN IMMEDIATE")
                    cursor.execute("SELECT loan_amount, status FROM loans WHERE id = ?", (loan_id,))
                    loan = cursor.fetchone()
                    if loan is None:
                        connection.rollback()
                        return jsonify(error="Loan not found."), 404
                    if loan["status"] != "Approved":
                        connection.rollback()
                        return jsonify(error="Payments can only be recorded for approved loans."), 409

                    cursor.execute(
                        "INSERT INTO payments (loan_id, payment_date, amount, payment_status) "
                        "VALUES (?, COALESCE(?, date('now')), ?, ?)",
                        (loan_id, record.get("payment_date"), amount, record.get("payment_status", "Completed")),
                    )
                    payment_id = cursor.lastrowid
                    cursor.execute("SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE loan_id = ?", (loan_id,))
                    total_paid = float(cursor.fetchone()["total"])
                    if total_paid >= float(loan["loan_amount"]):
                        cursor.execute("UPDATE loans SET status = 'Paid' WHERE id = ?", (loan_id,))
                    connection.commit()
                    cursor.execute("SELECT * FROM payments WHERE id = ?", (payment_id,))
                    saved_payment = cursor.fetchone()
                    return jsonify(api_row("payments", saved_payment)), 201

                connection.start_transaction()
                cursor.execute(
                    "SELECT amount, status, customer_id FROM loans WHERE id = %s FOR UPDATE",
                    (loan_id,),
                )
                loan = cursor.fetchone()
                if loan is None:
                    connection.rollback()
                    return jsonify(error="Loan not found."), 404
                if loan["status"] != "Approved":
                    connection.rollback()
                    return jsonify(error="Payments can only be recorded for approved loans."), 409
                if not record.get("payment_date"):
                    connection.rollback()
                    return jsonify(error="A payment date is required by the existing database schema."), 400
                if not record.get("method"):
                    connection.rollback()
                    return jsonify(error="A payment method is required by the existing database schema."), 400

                cursor.execute(
                    "INSERT INTO payments "
                    "(payment_code, customer_id, loan_id, amount, payment_date, method, status) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s)",
                    (
                        f"PAY{uuid.uuid4().hex[:12].upper()}",
                        loan["customer_id"],
                        mysql_loan_reference(loan_id),
                        amount,
                        record["payment_date"],
                        record["method"],
                        payment_status,
                    ),
                )
                payment_id = cursor.lastrowid
                cursor.execute(
                    "SELECT COALESCE(SUM(amount), 0) AS total FROM payments "
                    "WHERE loan_id = %s AND status = 'Paid'",
                    (mysql_loan_reference(loan_id),),
                )
                total_paid = float(cursor.fetchone()["total"])
                if payment_status == "Paid" and total_paid >= float(loan["amount"]):
                    cursor.execute("UPDATE loans SET status = 'Paid' WHERE id = %s", (loan_id,))

                cursor.execute("SELECT * FROM payments WHERE id = %s", (payment_id,))
                saved_payment = cursor.fetchone()
                return jsonify(api_row("payments", saved_payment)), 201
            finally:
                if "cursor" in locals():
                    cursor.close()
    except MySQLError:
        raise


@app.errorhandler(MySQLError)
def handle_mysql_error(error):
    logging.exception("MySQL request failed", exc_info=error)
    if error.errno in (1062, 1451, 1452):
        return jsonify(error="The record conflicts with an existing value or related records."), 409
    if error.errno in (1044, 1045):
        if error.msg == "LOAN_DB_USER is required for a MySQL connection.":
            return jsonify(
                error="Set LOAN_DB_USER to the username of an existing MySQL account."
            ), 503
        if error.msg == "LOAN_DB_PASSWORD is required for a MySQL connection.":
            return jsonify(
                error="Set LOAN_DB_PASSWORD to the password for the configured MySQL account."
            ), 503
        return jsonify(
            error="MySQL rejected the configured user or password. Verify LOAN_DB_USER, LOAN_DB_PASSWORD, "
            "and access to LOAN_DB_NAME."
        ), 503
    if error.errno == 1049:
        return jsonify(error="The configured MySQL database does not exist. Verify LOAN_DB_NAME."), 503
    return jsonify(
        error="MySQL is unavailable or the schema is missing. Check the database settings, schema, and MySQL service."
    ), 503


@app.errorhandler(sqlite3.Error)
def handle_sqlite_error(error):
    logging.exception("SQLite request failed", exc_info=error)
    return jsonify(error="SQLite database is unavailable or the schema is missing."), 503


def validate_database_connection():
    with database_connection() as connection:
        cursor = row_cursor(connection)
        try:
            for table in TABLES:
                cursor.execute(f"SELECT 1 FROM `{table}` LIMIT 0")
                cursor.fetchall()
            if not is_sqlite_connection(connection):
                cursor.execute(
                    "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS "
                    "WHERE TABLE_SCHEMA = %s",
                    (database_config()["database"],),
                )
                existing = {}
                for row in cursor.fetchall():
                    existing.setdefault(row["TABLE_NAME"], set()).add(row["COLUMN_NAME"])
                missing = {
                    table: sorted((set(columns) | {"id"}) - existing.get(table, set()))
                    for table, columns in MYSQL_TABLES.items()
                }
                missing = {table: columns for table, columns in missing.items() if columns}
                if missing:
                    details = "; ".join(
                        f"{table}: {', '.join(columns)}" for table, columns in missing.items()
                    )
                    raise MySQLError(
                        msg=f"The existing MySQL schema is missing required columns: {details}",
                        errno=1054,
                    )
        finally:
            cursor.close()


if __name__ == "__main__":
    try:
        validate_database_connection()
    except MySQLError as error:
        logging.error("Unable to connect to the configured MySQL database: %s", error.msg)
        raise SystemExit(1) from error

    app.run(
        host="127.0.0.1",
        port=int(os.getenv("PORT", "5000")),
        debug=False,
        use_reloader=False,
        threaded=True,
    )