; PuthiFlow Installer Script for NSIS
; Compile with: makensis PuthiFlow-Installer.nsi
; Produces: PuthiFlow-Setup-1.0.0.exe

!define APP_NAME "PuthiFlow"
!define APP_VERSION "1.0.0"
!define APP_PUBLISHER "PuthiFlow"
!define APP_URL "https://github.com/habibbrox2/puthiflow"
!define APP_ICON "assets\brand\puthiflow.ico"
!define INSTALLER_NAME "PuthiFlow-Setup-${APP_VERSION}.exe"
!define INSTALL_DIR "$PROGRAMFILES64\PuthiFlow"
!define APP_SOURCE_DIR "dist\PuthiFlow-win32-x64"

RequestExecutionLevel admin

!include "MUI2.nsh"

;--------------------------------
; Interface Settings
;--------------------------------

!define MUI_ABORTWARNING
!define MUI_ICON "${APP_ICON}"
!define MUI_UNICON "${APP_ICON}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

!insertmacro MUI_LANGUAGE "English"

;--------------------------------
; Installer Sections
;--------------------------------

Section "MainSection" SEC01
  SetOutPath "$INSTDIR"

  ; Copy all application files
  File /r "${APP_SOURCE_DIR}\*"

  ; Create shortcuts
  CreateShortCut "$SMPROGRAMS\$APP_NAME.lnk" "$INSTDIR\$APP_NAME.exe" "" "${APP_ICON}" 0
  CreateShortCut "$DESKTOP\$APP_NAME.lnk" "$INSTDIR\$APP_NAME.exe" "" "${APP_ICON}" 0

  ; Write uninstaller
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; Registry entries
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$APP_NAME" "DisplayName" "$APP_NAME"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$APP_NAME" "Publisher" "$APP_PUBLISHER"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$APP_NAME" "DisplayVersion" "$APP_VERSION"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$APP_NAME" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$APP_NAME" "UninstallString" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$APP_NAME" "URLInfoAbout" "$APP_URL"
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$APP_NAME" "Publisher" "$APP_PUBLISHER"

SectionEnd

;--------------------------------
; Uninstaller Section
;--------------------------------

Section "Uninstall"
  ; Remove shortcuts
  Delete "$SMPROGRAMS\$APP_NAME.lnk"
  Delete "$DESKTOP\$APP_NAME.lnk"

  ; Remove installed files
  RMDir /r "$INSTDIR"

  ; Remove registry entries
  DeleteRegKey HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\$APP_NAME"

SectionEnd
