; MARIS Worker installers for Windows (spec Part 36): one script, three variants.
;   makensis -DVARIANT=worker|gpu|code_runner -DVERSION=x.y.z -DSTAGE=<files> -DOUTDIR=<out> worker.nsi
; Built by build.sh. Installs for the current user (no administrator rights), next to nothing else.
; Nothing secret is inside: the server and a one-time pairing string are entered while installing,
; read from maris-worker.ini beside Setup.exe (an issued configuration), or passed as
;   Setup.exe /S /SERVER=https://maris.congty.vn /PAIRING=maris1.… /AUTOSTART=1

Unicode true
!include MUI2.nsh
!include nsDialogs.nsh
!include LogicLib.nsh
!include FileFunc.nsh

!if "${VARIANT}" == "gpu"
  !define PRODUCT "MARIS GPU Worker"
  !define SLUG "MARIS-GPU-Worker"
  !define RUNARGS "run"
  !define INTRO "GPU Worker nhận việc AI cục bộ (Ollama), xử lý ảnh và video của MARIS bằng GPU NVIDIA của máy này.$\r$\n$\r$\nChỉ cài trên máy có GPU phù hợp và đã cài driver NVIDIA."
!else if "${VARIANT}" == "code_runner"
  !define PRODUCT "MARIS Code Runner"
  !define SLUG "MARIS-Code-Runner"
  !define RUNARGS "run --allow-code"
  !define INTRO "Code Runner chạy mã và kiểm thử của AI Development Studio trong sandbox Docker trên máy này.$\r$\n$\r$\nChỉ cài trên máy được cấp quyền phát triển. Cần Docker Desktop đang chạy. Thiết bị phải được tạo với loại Code Runner trên trang Hạ tầng."
!else
  !define PRODUCT "MARIS Worker"
  !define SLUG "MARIS-Worker"
  !define RUNARGS "run"
  !define INTRO "MARIS Worker báo CPU, RAM, ổ đĩa của máy này cho MARIS và nhận việc: kiểm tra máy, AI cục bộ, xử lý ảnh và video."
!endif
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${SLUG}"

Name "${PRODUCT} ${VERSION}"
OutFile "${OUTDIR}\${SLUG}-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\${PRODUCT}"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=0 "ProductName" "${PRODUCT}"
VIAddVersionKey /LANG=0 "FileDescription" "${PRODUCT} Setup"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "CompanyName" "MARIS"
VIAddVersionKey /LANG=0 "LegalCopyright" "MARIS"

Var Server
Var Pairing
Var Autostart
Var Paired
Var ServerBox
Var PairingBox
Var AutostartBox

!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Cài ${PRODUCT} ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "${INTRO}$\r$\n$\r$\nWorker chỉ kết nối ra máy chủ MARIS: không mở cổng nào và không chạy lệnh do máy chủ gửi. Bộ cài không chứa khóa hay mật khẩu nào; máy này nhận khóa thiết bị riêng khi ghép nối."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
Page custom PairPage PairPageLeave
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "Chạy ${PRODUCT} ngay"
!define MUI_FINISHPAGE_RUN_FUNCTION StartWorker
!define MUI_PAGE_CUSTOMFUNCTION_PRE FinishPre
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Vietnamese"

; $R2 = the value of option $R1 (like "/SERVER=") in the command line $R0, up to the next space,
; without quotes; empty when absent. Option names match without regard to case.
Function ArgValue
  StrCpy $R2 ""
  StrLen $R3 $R1
  StrLen $R4 $R0
  StrCpy $R5 0
  ${DoWhile} $R5 < $R4
    StrCpy $R6 $R0 $R3 $R5
    ${If} $R6 == $R1
      IntOp $R5 $R5 + $R3
      ${Do}
        StrCpy $R6 $R0 1 $R5
        ${If} $R6 == ""
        ${OrIf} $R6 == " "
          ${ExitDo}
        ${EndIf}
        ${If} $R6 != '"'
          StrCpy $R2 "$R2$R6"
        ${EndIf}
        IntOp $R5 $R5 + 1
      ${Loop}
      Return
    ${EndIf}
    IntOp $R5 $R5 + 1
  ${Loop}
FunctionEnd

Function .onInit
  StrCpy $Autostart "1"
  ; An issued configuration beside Setup.exe (no secret: the server address only).
  ReadINIStr $Server "$EXEDIR\maris-worker.ini" "MARIS" "server"
  ${GetParameters} $R0
  ; Not GetOptions: it cuts a value at "/", so /SERVER=https://… would become "https:".
  StrCpy $R1 "/SERVER="
  Call ArgValue
  ${If} $R2 != ""
    StrCpy $Server $R2
  ${EndIf}
  StrCpy $R1 "/PAIRING="
  Call ArgValue
  StrCpy $Pairing $R2
  StrCpy $R1 "/AUTOSTART="
  Call ArgValue
  ${If} $R2 != ""
    StrCpy $Autostart $R2
  ${EndIf}

!if "${VARIANT}" == "gpu"
  ${IfNot} ${FileExists} "$SYSDIR\nvidia-smi.exe"
  ${AndIfNot} ${FileExists} "$PROGRAMFILES64\NVIDIA Corporation\NVSMI\nvidia-smi.exe"
    MessageBox MB_YESNO|MB_ICONEXCLAMATION "Không thấy GPU NVIDIA (nvidia-smi) trên máy này. GPU Worker chỉ nên cài trên máy có GPU phù hợp; máy thường dùng MARIS Worker.$\r$\n$\r$\nVẫn cài?" /SD IDYES IDYES +2
    Abort
  ${EndIf}
!else if "${VARIANT}" == "code_runner"
  SearchPath $R2 "docker.exe"
  ${If} $R2 == ""
  ${AndIfNot} ${FileExists} "$PROGRAMFILES64\Docker\Docker\resources\bin\docker.exe"
    MessageBox MB_YESNO|MB_ICONEXCLAMATION "Chưa thấy Docker Desktop. Code Runner cần Docker để chạy mã trong sandbox. Cài bằng:$\r$\nwinget install --id Docker.DockerDesktop -e$\r$\n$\r$\nVẫn cài (cài Docker sau)?" /SD IDYES IDYES +2
    Abort
  ${EndIf}
!endif
FunctionEnd

Function PairPage
  !insertmacro MUI_HEADER_TEXT "Ghép nối với MARIS" "Lấy chuỗi ghép nối ở MARIS: Hạ tầng, Thêm thiết bị."
  nsDialogs::Create 1018
  Pop $R0
  ${NSD_CreateLabel} 0 0 100% 12u "Địa chỉ MARIS (ví dụ https://maris.congty.vn):"
  ${NSD_CreateText} 0 13u 100% 12u "$Server"
  Pop $ServerBox
  ${NSD_CreateLabel} 0 32u 100% 12u "Chuỗi ghép nối (dùng được một lần, hết hạn sau 30 phút):"
  ${NSD_CreateText} 0 45u 100% 12u "$Pairing"
  Pop $PairingBox
  ${If} ${FileExists} "$PROFILE\.maris-worker\config.json"
    ${NSD_CreateLabel} 0 62u 100% 20u "Máy này đã ghép nối. Để trống chuỗi ghép nối để giữ nguyên."
  ${Else}
    ${NSD_CreateLabel} 0 62u 100% 20u "Để trống nếu muốn ghép nối sau (Start menu, Ghép nối lại)."
  ${EndIf}
  Pop $R0
  ${NSD_CreateCheckbox} 0 86u 100% 12u "Chạy ${PRODUCT} cùng Windows"
  Pop $AutostartBox
  ${If} $Autostart == "1"
    ${NSD_Check} $AutostartBox
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function PairPageLeave
  ${NSD_GetText} $ServerBox $Server
  ${NSD_GetText} $PairingBox $Pairing
  ${NSD_GetState} $AutostartBox $R0
  ${If} $R0 == ${BST_CHECKED}
    StrCpy $Autostart "1"
  ${Else}
    StrCpy $Autostart "0"
  ${EndIf}
  ${If} $Pairing != ""
  ${AndIf} $Server == ""
    MessageBox MB_OK|MB_ICONEXCLAMATION "Nhập địa chỉ MARIS để ghép nối."
    Abort
  ${EndIf}
FunctionEnd

Section "Install"
  ; A Worker of this install still running holds node.exe: ask to close it first.
  retry:
  ClearErrors
  ${If} ${FileExists} "$INSTDIR\node\node.exe"
    Delete "$INSTDIR\node\node.exe"
    ${If} ${Errors}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${PRODUCT} đang chạy. Đóng cửa sổ của nó rồi bấm Thử lại." /SD IDCANCEL IDRETRY retry
      Abort
    ${EndIf}
  ${EndIf}
  RMDir /r "$INSTDIR\app"

  SetOutPath "$INSTDIR"
  File /r "${STAGE}\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\${PRODUCT}"
  CreateShortcut "$SMPROGRAMS\${PRODUCT}\${PRODUCT}.lnk" "$INSTDIR\maris-worker.cmd" "${RUNARGS}" "$INSTDIR\node\node.exe" 0
  CreateShortcut "$SMPROGRAMS\${PRODUCT}\Ghép nối lại.lnk" "$INSTDIR\pair.cmd"
  CreateShortcut "$SMPROGRAMS\${PRODUCT}\Hướng dẫn.lnk" "$WINDIR\notepad.exe" '"$INSTDIR\HUONG-DAN.md"'
  CreateShortcut "$SMPROGRAMS\${PRODUCT}\Gỡ cài đặt.lnk" "$INSTDIR\Uninstall.exe"
  Delete "$SMSTARTUP\${PRODUCT}.lnk"
  ${If} $Autostart == "1"
    CreateShortcut "$SMSTARTUP\${PRODUCT}.lnk" "$INSTDIR\maris-worker.cmd" "${RUNARGS}" "$INSTDIR\node\node.exe" 0 SW_SHOWMINIMIZED
  ${EndIf}

  WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${PRODUCT}"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "MARIS"
  WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\node\node.exe"
  WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" $0

  ; Device verification: trade the one-time pairing string for this machine's own device key.
  StrCpy $Paired "0"
  ${If} ${FileExists} "$PROFILE\.maris-worker\config.json"
    StrCpy $Paired "1"
  ${EndIf}
  ${If} $Pairing != ""
    Delete "$INSTDIR\ghep-noi-loi.txt"
    DetailPrint "Ghép nối với $Server ..."
    nsExec::ExecToStack '"$INSTDIR\node\node.exe" "$INSTDIR\app\dist\cli.js" pair "$Pairing" --server "$Server"'
    Pop $0
    Pop $1
    DetailPrint $1
    ${If} $0 == "0"
      StrCpy $Paired "1"
    ${Else}
      ; Kept for silent installs (/S): why pairing failed.
      FileOpen $2 "$INSTDIR\ghep-noi-loi.txt" w
      FileWrite $2 "exit $0$\r$\nserver: $Server$\r$\n$1"
      FileClose $2
      MessageBox MB_OK|MB_ICONEXCLAMATION "Chưa ghép nối được:$\r$\n$1$\r$\nLấy chuỗi mới trên trang Hạ tầng rồi mở Ghép nối lại trong Start menu." /SD IDOK
      SetErrorLevel 3
    ${EndIf}
  ${EndIf}
SectionEnd

Function FinishPre
  ${If} $Paired != "1"
    ; Nothing to run before pairing: no "run now" box.
    SendMessage $mui.FinishPage.Run ${BM_SETCHECK} ${BST_UNCHECKED} 0
    ShowWindow $mui.FinishPage.Run ${SW_HIDE}
  ${EndIf}
FunctionEnd

Function StartWorker
  ExecShell "open" "$INSTDIR\maris-worker.cmd" "${RUNARGS}"
FunctionEnd

Section "Uninstall"
  Delete "$SMSTARTUP\${PRODUCT}.lnk"
  RMDir /r "$SMPROGRAMS\${PRODUCT}"
  RMDir /r "$INSTDIR\node"
  RMDir /r "$INSTDIR\app"
  Delete "$INSTDIR\maris-worker.cmd"
  Delete "$INSTDIR\pair.cmd"
  Delete "$INSTDIR\HUONG-DAN.md"
  Delete "$INSTDIR\ghep-noi-loi.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${UNINST_KEY}"
  ${If} ${FileExists} "$PROFILE\.maris-worker\config.json"
    MessageBox MB_YESNO|MB_ICONQUESTION "Xóa luôn khóa thiết bị của máy này (thư mục .maris-worker)?$\r$\nChọn Có nếu máy này không làm Worker cho MARIS nữa, và thu hồi thiết bị trên trang Hạ tầng." /SD IDNO IDNO +2
    RMDir /r "$PROFILE\.maris-worker"
  ${EndIf}
SectionEnd
