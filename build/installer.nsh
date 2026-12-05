; Регистрация CrunchyBrowser как браузера.
; Пишем в HKCU — установка идёт без прав администратора.
; Само приложение по умолчанию стать не может (так устроен Windows),
; но после этих ключей оно появляется в списке «Приложения по умолчанию».

!macro customInstall
  WriteRegStr HKCU "Software\Classes\CrunchyBrowser\shell\open\command" "" '"$INSTDIR\CrunchyBrowser.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\CrunchyBrowser\DefaultIcon" "" '"$INSTDIR\CrunchyBrowser.exe",0'

  WriteRegStr HKCU "Software\Classes\Applications\CrunchyBrowser.exe\shell\open\command" "" '"$INSTDIR\CrunchyBrowser.exe" "%1"'

  WriteRegStr HKCU "Software\CrunchyBrowser\Capabilities" "ApplicationName" "CrunchyBrowser"
  WriteRegStr HKCU "Software\CrunchyBrowser\Capabilities" "ApplicationDescription" "Chromium-based browser"
  WriteRegStr HKCU "Software\CrunchyBrowser\Capabilities" "ApplicationIcon" '"$INSTDIR\CrunchyBrowser.exe",0'
  WriteRegStr HKCU "Software\CrunchyBrowser\Capabilities\URLAssociations" "http" "CrunchyBrowser"
  WriteRegStr HKCU "Software\CrunchyBrowser\Capabilities\URLAssociations" "https" "CrunchyBrowser"
  WriteRegStr HKCU "Software\CrunchyBrowser\Capabilities\FileAssociations" ".htm" "CrunchyBrowser"
  WriteRegStr HKCU "Software\CrunchyBrowser\Capabilities\FileAssociations" ".html" "CrunchyBrowser"

  WriteRegStr HKCU "Software\RegisteredApplications" "CrunchyBrowser" "Software\CrunchyBrowser\Capabilities"
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\CrunchyBrowser"
  DeleteRegKey HKCU "Software\Classes\Applications\CrunchyBrowser.exe"
  DeleteRegKey HKCU "Software\CrunchyBrowser"
  DeleteRegValue HKCU "Software\RegisteredApplications" "CrunchyBrowser"
!macroend
