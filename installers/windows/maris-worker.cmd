@echo off
rem MARIS Worker: the Node.js bundled with this install runs the Worker. Same commands as "pnpm worker".
"%~dp0node\node.exe" "%~dp0app\dist\cli.js" %*
