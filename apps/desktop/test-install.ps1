# Installs the MARIS Desktop Pro NSIS setup silently, checks the installed app (version, OS
# credential store, hardware report), then uninstalls it. Used by CI on windows-latest.
param([Parameter(Mandatory = $true)][string]$Setup)
$ErrorActionPreference = 'Stop'

function Run($exe, $argList) {
  $out = Join-Path $env:RUNNER_TEMP 'desktop-out.txt'
  $err = Join-Path $env:RUNNER_TEMP 'desktop-err.txt'
  $p = Start-Process -FilePath $exe -ArgumentList $argList -Wait -PassThru -NoNewWindow `
    -RedirectStandardOutput $out -RedirectStandardError $err
  $text = (Get-Content $out -Raw) + (Get-Content $err -Raw)
  Write-Host "$exe $argList -> $($p.ExitCode): $text"
  if ($p.ExitCode -ne 0) { throw "$exe $argList exited with $($p.ExitCode)" }
  return $text
}

$p = Start-Process -FilePath $Setup -ArgumentList '/S' -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "setup exited with $($p.ExitCode)" }

$dir = Join-Path $env:LOCALAPPDATA 'MARIS Desktop Pro'
$exe = Join-Path $dir 'maris-desktop.exe'
if (-not (Test-Path $exe)) {
  Get-ChildItem $env:LOCALAPPDATA -Recurse -Filter 'maris-desktop.exe' -ErrorAction SilentlyContinue | ForEach-Object { Write-Host $_.FullName }
  throw "maris-desktop.exe not found in $dir"
}

$v = Run $exe '--version'
$want = (Get-Content (Join-Path $PSScriptRoot 'src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json).version
if ($v -notmatch [regex]::Escape("MARIS Desktop Pro $want")) { throw "unexpected version: $v" }

$t = Run $exe '--self-test'
if ($t -notmatch 'self-test ok') { throw "self-test failed: $t" }

# Per-user install: the uninstall entry lives under HKCU, and the uninstaller removes the app.
$key = Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' |
  Where-Object { (Get-ItemProperty $_.PSPath).DisplayName -eq 'MARIS Desktop Pro' }
if (-not $key) { throw 'no uninstall entry under HKCU' }

# The uninstaller deletes the app once and goes on without a word when Windows still holds the
# file. On CI that happened now and then right after the self-test (the report then showed the
# uninstaller had finished, the entry was gone and the file was no longer held). So the uninstaller
# starts only once nothing holds the app; how long that took is written down.
$held = 0
for (; $held -lt 60; $held++) {
  try {
    $f = [System.IO.File]::Open($exe, 'Open', 'ReadWrite', 'None')
    $f.Close()
    break
  } catch {
    if ($held -eq 0) {
      Write-Host "maris-desktop.exe is still held after the self-test: $($_.Exception.Message)"
      Get-Process -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -like 'maris-desktop*' -or $_.Name -like 'msedgewebview2*' } |
        ForEach-Object { Write-Host "  $($_.Name) pid $($_.Id) started $($_.StartTime)" }
    }
    Start-Sleep -Milliseconds 500
  }
}
if ($held -ge 60) { throw 'maris-desktop.exe is still held 30 seconds after the self-test' }
Write-Host "maris-desktop.exe was free after $($held * 0.5) seconds"

$p = Start-Process -FilePath (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "uninstall exited with $($p.ExitCode)" }
for ($i = 0; $i -lt 30 -and (Test-Path $exe); $i++) { Start-Sleep -Seconds 1 }
if (Test-Path $exe) {
  # This check has failed now and then on CI and passed on a re-run. Say what is still there and
  # what holds it, so the cause can be found; the check itself is unchanged.
  Write-Host "Left in ${dir}:"
  Get-ChildItem $dir -Recurse -Force -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "  $($_.FullName) ($($_.Length) bytes)" }
  Write-Host 'Processes that may hold it:'
  Get-Process -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'maris-desktop*' -or $_.Name -like 'Un_*' -or $_.Name -like 'uninstall*' -or $_.Name -like 'msedgewebview2*' } |
    ForEach-Object { Write-Host "  $($_.Name) pid $($_.Id) started $($_.StartTime) path $($_.Path)" }
  try {
    $f = [System.IO.File]::Open($exe, 'Open', 'ReadWrite', 'None')
    $f.Close()
    Write-Host 'maris-desktop.exe is not locked: the uninstaller did not try to delete it, or stopped early'
  } catch {
    Write-Host "maris-desktop.exe is locked: $($_.Exception.Message)"
  }
  $still = Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' |
    Where-Object { (Get-ItemProperty $_.PSPath).DisplayName -eq 'MARIS Desktop Pro' }
  Write-Host "Uninstall entry still under HKCU: $([bool]$still)"
  throw 'uninstall left maris-desktop.exe behind'
}
Write-Host 'MARIS Desktop Pro installer ok'
