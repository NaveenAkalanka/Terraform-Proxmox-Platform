# Sanitized showcase copy. Not connected to real infrastructure.
# Loads variables from .env into the current PowerShell session
Get-Content "$PSScriptRoot\.env" | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#')) {
        $name, $value = $line -split '=', 2
        Set-Item -Path "Env:$($name.Trim())" -Value $value.Trim()
    }
}
Write-Host "Loaded .env"
