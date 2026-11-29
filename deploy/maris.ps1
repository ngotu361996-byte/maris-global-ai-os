# MARIS Server on Windows with Docker Desktop: runs maris.sh through Git Bash (comes with Git for Windows).
#   powershell -ExecutionPolicy Bypass -File deploy\maris.ps1 install
#   powershell -ExecutionPolicy Bypass -File C:\maris\maris.ps1 status | update | rollback | backup
# The install goes to C:\maris unless you pass --dir. Same commands and options as maris.sh.
$ErrorActionPreference = 'Stop'
$bash = @("$env:ProgramFiles\Git\bin\bash.exe", "${env:ProgramFiles(x86)}\Git\bin\bash.exe", "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $bash) { throw 'Cần Git for Windows (Git Bash): winget install --id Git.Git -e' }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Cần Docker Desktop: winget install --id Docker.DockerDesktop -e' }
$script = Join-Path $PSScriptRoot 'maris.sh'
$rest = @($args)
if ($rest.Count -gt 0 -and $rest[0] -eq 'install' -and -not ($rest -contains '--dir')) { $rest += @('--dir', 'C:/maris') }
if ($rest.Count -gt 0 -and $rest[0] -eq 'install' -and -not ($rest -contains '--url') -and -not ($rest -contains '--domain')) { $rest += @('--url', 'http://localhost') }
& $bash $script.Replace('\', '/') @rest
if ($rest.Count -gt 0 -and $rest[0] -eq 'install' -and $LASTEXITCODE -eq 0) {
  $dir = $rest[[array]::IndexOf($rest, '--dir') + 1]
  Copy-Item (Join-Path $PSScriptRoot 'maris.ps1') (Join-Path $dir 'maris.ps1') -Force
}
exit $LASTEXITCODE
