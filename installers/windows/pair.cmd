@echo off
chcp 65001 >nul
title MARIS Worker - Ghép nối
echo Lấy chuỗi ghép nối ở MARIS: Hạ tầng, Thêm thiết bị (dùng được một lần, hết hạn sau 30 phút).
echo.
set /p "MARIS_SERVER=Địa chỉ MARIS (ví dụ https://maris.congty.vn): "
set /p "MARIS_PAIRING=Chuỗi ghép nối (maris1....): "
call "%~dp0maris-worker.cmd" pair "%MARIS_PAIRING%" --server "%MARIS_SERVER%"
echo.
pause
