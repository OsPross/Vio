; Vio: own texts for the welcome and finish pages (UTF-8 with BOM for Polish letters).
!define MUI_WELCOMEPAGE_TITLE "Witaj w Vio"
!define MUI_WELCOMEPAGE_TEXT "Za chwilę zainstalujesz Vio, spokojną i prywatną przeglądarkę.$\r$\n$\r$\nW środku: tryb prywatny, który niczego nie zapisuje, karty Tor, blokowanie reklam i trackerów oraz zaszyfrowany sejf haseł.$\r$\n$\r$\nKliknij Dalej, żeby zacząć."
!define MUI_FINISHPAGE_TITLE "Vio jest gotowe"
!define MUI_FINISHPAGE_TEXT "Instalacja zakończona. Skrót Vio czeka na pulpicie i w menu Start.$\r$\n$\r$\nMiłego przeglądania."
!define MUI_FINISHPAGE_RUN_TEXT "Uruchom Vio teraz"
!define MUI_UNWELCOMEPAGE_TITLE "Odinstalowanie Vio"
!define MUI_UNWELCOMEPAGE_TEXT "Vio zostanie usunięte z tego komputera.$\r$\n$\r$\nTwoje zakładki, hasła i ustawienia zostają na dysku, więc po ponownej instalacji wszystko wróci."

; Settings → Apps and the Start menu run the uninstaller without /S: show Vio's own window.
; It runs from %TEMP% and then calls this uninstaller again with /S. If anything fails,
; the standard uninstaller pages below still work.
!macro customUnInit
  ${IfNot} ${Silent}
    ${If} ${FileExists} "$INSTDIR\vio-uninstall.exe"
      ClearErrors
      CopyFiles /SILENT "$INSTDIR\vio-uninstall.exe" "$TEMP\vio-uninstall.exe"
      ${IfNot} ${Errors}
        SetOutPath $TEMP
        Exec '"$TEMP\vio-uninstall.exe" /uninstall "/dir=$INSTDIR"'
        ${IfNot} ${Errors}
          Quit
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; List Vio among the browsers in Windows "Default apps". This does not make it the default:
; only the user can do that in Settings.
!macro customInstall
  WriteRegStr HKCU "Software\Classes\VioHTML" "" "Vio HTML Document"
  WriteRegStr HKCU "Software\Classes\VioHTML\DefaultIcon" "" "$INSTDIR\uninstallerIcon.ico"
  WriteRegStr HKCU "Software\Classes\VioHTML\shell\open\command" "" '"$INSTDIR\Vio.exe" "%1"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio" "" "Vio"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\DefaultIcon" "" "$INSTDIR\uninstallerIcon.ico"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\shell\open\command" "" '"$INSTDIR\Vio.exe"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities" "ApplicationName" "Vio"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities" "ApplicationDescription" "Vio web browser"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities" "ApplicationIcon" "$INSTDIR\uninstallerIcon.ico"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities\URLAssociations" "http" "VioHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Vio\Capabilities\URLAssociations" "https" "VioHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "Vio" "Software\Clients\StartMenuInternet\Vio\Capabilities"
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\RegisteredApplications" "Vio"
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Vio"
    DeleteRegKey HKCU "Software\Classes\VioHTML"
  ${EndIf}
!macroend

; electron-builder shows no welcome page by default: add one (skipped on silent auto-updates).
!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !insertmacro MUI_PAGE_WELCOME
!macroend
