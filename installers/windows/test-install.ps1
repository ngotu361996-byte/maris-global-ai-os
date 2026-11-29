# CI check of the Windows installers on a real Windows machine (GitHub windows-latest).
# Installs silently, pairs with a stand-in MARIS that answers /api/v1/agent/pair, runs the Worker
# commands and sharp with the bundled Node.js, then uninstalls.
param([Parameter(Mandatory)] [string] $Dir, [Parameter(Mandatory)] [string] $Version)
$ErrorActionPreference = 'Stop'
function Check($ok, $what) { if (-not $ok) { throw "FAILED: $what" } ; Write-Host "ok: $what" }

# Stand-in MARIS for pairing.
$fake = Join-Path $env:RUNNER_TEMP 'fake-maris.js'
@'
require('http').createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    if (req.method === 'POST' && req.url === '/api/v1/agent/pair' && JSON.parse(body).pairing === 'maris1.thu-nghiem') {
      res.writeHead(201, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ tenantId: '00000000-0000-4000-8000-000000000001', deviceId: '00000000-0000-4000-8000-000000000002', name: 'MAY-THU', token: 'x'.repeat(40) }));
    }
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'PAIRING_INVALID', message: 'Chuỗi ghép nối không đúng' } }));
  });
}).listen(8787, '127.0.0.1');
'@ | Set-Content -Encoding utf8 $fake
$server = Start-Process node -ArgumentList $fake -PassThru -WindowStyle Hidden
Start-Sleep 2

try {
  # 1. MARIS Worker, paired during install, starting with Windows.
  $p = Start-Process (Join-Path $Dir "MARIS-Worker-Setup-$Version.exe") -ArgumentList '/S', '/SERVER=http://127.0.0.1:8787', '/PAIRING=maris1.thu-nghiem', '/AUTOSTART=1' -Wait -PassThru
  $inst = Join-Path $env:LOCALAPPDATA 'Programs\MARIS Worker'
  if ($p.ExitCode -ne 0) {
    Write-Host 'Installer pairing log:'
    Get-Content "$inst\ghep-noi-loi.txt" -ErrorAction SilentlyContinue
    Write-Host 'Pairing by hand, to show why:'
    & "$inst\node\node.exe" "$inst\app\dist\cli.js" pair maris1.thu-nghiem --server http://127.0.0.1:8787
  }
  Check ($p.ExitCode -eq 0) "Worker setup exit code 0 (got $($p.ExitCode))"
  Check (Test-Path "$inst\node\node.exe") 'bundled node.exe'
  Check (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\MARIS Worker.lnk") 'starts with Windows'
  Check (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\MARIS Worker\MARIS Worker.lnk") 'Start menu shortcut'
  $cfg = Get-Content "$env:USERPROFILE\.maris-worker\config.json" -Raw | ConvertFrom-Json
  Check ($cfg.server -eq 'http://127.0.0.1:8787/api/v1' -and $cfg.name -eq 'MAY-THU') 'paired: device key saved for this user'
  $help = & "$inst\maris-worker.cmd" help | Out-String
  Check ($help -match "MARIS Worker $Version") 'maris-worker.cmd help'
  $status = & "$inst\maris-worker.cmd" status | Out-String
  Check ($status -match 'MAY-THU') 'maris-worker.cmd status'
  $sharp = & "$inst\node\node.exe" -e "require(process.argv[1]+'/node_modules/sharp')({create:{width:4,height:4,channels:3,background:'#c00'}}).png().toBuffer().then(b=>console.log('png',b.length))" "$inst\app" | Out-String
  Check ($sharp -match 'png \d+') 'image processing (sharp for win32-x64)'
  $reg = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MARIS-Worker'
  Check ($reg.DisplayVersion -eq $Version) 'listed in Apps & features'

  # 2. Code Runner with a wrong pairing string: installed, not paired, exit code 3.
  Rename-Item "$env:USERPROFILE\.maris-worker" "$env:USERPROFILE\.maris-worker.bak"
  $p = Start-Process (Join-Path $Dir "MARIS-Code-Runner-Setup-$Version.exe") -ArgumentList '/S', '/SERVER=http://127.0.0.1:8787', '/PAIRING=maris1.sai', '/AUTOSTART=0' -Wait -PassThru
  Check ($p.ExitCode -eq 3) "Code Runner setup reports failed pairing with 3 (got $($p.ExitCode))"
  Check (Test-Path "$env:LOCALAPPDATA\Programs\MARIS Code Runner\maris-worker.cmd") 'Code Runner installed'
  Check (-not (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\MARIS Code Runner.lnk")) 'no autostart when /AUTOSTART=0'
  Check (-not (Test-Path "$env:USERPROFILE\.maris-worker\config.json")) 'no device key after failed pairing'

  # 3. GPU Worker installs without pairing (no GPU here: the warning answers Yes in silent mode).
  $p = Start-Process (Join-Path $Dir "MARIS-GPU-Worker-Setup-$Version.exe") -ArgumentList '/S' -Wait -PassThru
  Check ($p.ExitCode -eq 0) "GPU Worker setup exit code 0 (got $($p.ExitCode))"

  # 4. Uninstall keeps the device key unless asked (silent default: keep).
  Remove-Item -Recurse -Force "$env:USERPROFILE\.maris-worker" -ErrorAction SilentlyContinue
  Rename-Item "$env:USERPROFILE\.maris-worker.bak" "$env:USERPROFILE\.maris-worker"
  $p = Start-Process "$inst\Uninstall.exe" -ArgumentList '/S', "_?=$inst" -Wait -PassThru
  Check ($p.ExitCode -eq 0) 'uninstall exit code 0'
  Check (-not (Test-Path "$inst\node")) 'files removed'
  Check (-not (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Startup\MARIS Worker.lnk")) 'autostart removed'
  Check (Test-Path "$env:USERPROFILE\.maris-worker\config.json") 'device key kept'
} finally {
  Stop-Process $server -ErrorAction SilentlyContinue
}
