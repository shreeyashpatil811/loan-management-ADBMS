$ErrorActionPreference = 'Stop'

$projectRoot = $PSScriptRoot
$python = Join-Path $projectRoot '.venv\Scripts\python.exe'

if (-not (Test-Path $python)) {
    throw "Python environment not found at $python. Create it with 'py -m venv .venv' and install requirements with '.\.venv\Scripts\python.exe -m pip install -r requirements.txt'."
}

& $python -c "import flask, mysql.connector"
if ($LASTEXITCODE -ne 0) {
    throw "Flask or mysql-connector-python is missing. Run '.\.venv\Scripts\python.exe -m pip install -r requirements.txt' and retry."
}

$listener = Get-NetTCPConnection -LocalPort 5000 -State Listen -ErrorAction SilentlyContinue
if ($listener) {
    $processIds = ($listener | Select-Object -ExpandProperty OwningProcess -Unique) -join ', '
    throw "Port 5000 is already in use by process $processIds. Stop the previous LoanPro server with Ctrl+C in its terminal, then run this script again."
}

Push-Location $projectRoot
try {
    if (-not $env:LOAN_DB_TYPE) {
        $env:LOAN_DB_TYPE = 'mysql'
    }

    if ($env:LOAN_DB_TYPE -eq 'mysql') {
        if (-not $env:LOAN_DB_HOST) { $env:LOAN_DB_HOST = '127.0.0.1' }
        if (-not $env:LOAN_DB_PORT) { $env:LOAN_DB_PORT = '3307' }
        if (-not $env:LOAN_DB_NAME) { $env:LOAN_DB_NAME = 'loan_management' }
        if (-not $env:LOAN_DB_USER) { $env:LOAN_DB_USER = 'root' }

        if (-not $env:LOAN_DB_PASSWORD) {
            $securePassword = Read-Host "Enter the MySQL password for $($env:LOAN_DB_USER)" -AsSecureString
            $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
            try {
                $env:LOAN_DB_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
            }
            finally {
                [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
            }
        }

        Write-Host 'Checking the MySQL connection and required tables...'
        & $python -c "import server; server.validate_database_connection(); print('MySQL connection and required tables are ready.')"
        if ($LASTEXITCODE -ne 0) {
            throw 'MySQL preflight failed. Check that the MySQL80 service is running and that the configured account can access loan_management.'
        }
        Write-Host 'Starting LoanPro in MySQL mode at http://127.0.0.1:5000/login.html. Keep this terminal open.'
    }
    else {
        $env:LOAN_DB_PATH = (Join-Path $projectRoot 'loan_management.db')
        Write-Host 'Using the bundled SQLite database at loan_management.db.'
        & $python -c "import server; server.validate_database_connection(); print('SQLite database and required tables are ready.')"
        if ($LASTEXITCODE -ne 0) {
            throw 'SQLite preflight failed. Check that loan_management.db exists and includes the required tables.'
        }
        Write-Host 'Starting LoanPro in SQLite mode at http://127.0.0.1:5000/login.html. Keep this terminal open.'
    }

    & $python (Join-Path $projectRoot 'server.py')
    if ($LASTEXITCODE -ne 0) {
        throw "LoanPro server exited with code $LASTEXITCODE."
    }
}
finally {
    Remove-Item Env:\LOAN_DB_TYPE, Env:\LOAN_DB_HOST, Env:\LOAN_DB_PORT, Env:\LOAN_DB_NAME, Env:\LOAN_DB_USER, Env:\LOAN_DB_PASSWORD, Env:\LOAN_DB_PATH -ErrorAction SilentlyContinue
    Pop-Location
}
