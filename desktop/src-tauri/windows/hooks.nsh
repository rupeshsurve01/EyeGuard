!define BLINK_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"

; Carry forward only the old installer's exact opt-in command. Keep the
; registry value name so a Windows Startup Apps override stays in effect.
!macro NSIS_HOOK_POSTINSTALL
  ReadRegStr $R0 HKCU "${BLINK_RUN_KEY}" "BlinkSentry"
  ReadRegStr $R1 HKCU "Software\eyeguard\eyeguard" ""
  ${If} $R0 == ""
  ${AndIf} $R1 != ""
    ReadRegStr $R0 HKCU "${BLINK_RUN_KEY}" "EyeGuard"
    ${If} $R0 == '"$R1\eyeguard.exe"'
      WriteRegStr HKCU "${BLINK_RUN_KEY}" "EyeGuard" '"$INSTDIR\${MAINBINARYNAME}.exe"'
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    ReadRegStr $R0 HKCU "${BLINK_RUN_KEY}" "BlinkSentry"
    ${If} $R0 == '"$INSTDIR\${MAINBINARYNAME}.exe"'
      DeleteRegValue HKCU "${BLINK_RUN_KEY}" "BlinkSentry"
    ${ElseIf} $R0 == '"$INSTDIR\${MAINBINARYNAME}.exe" --background'
      DeleteRegValue HKCU "${BLINK_RUN_KEY}" "BlinkSentry"
    ${EndIf}
    ReadRegStr $R0 HKCU "${BLINK_RUN_KEY}" "EyeGuard"
    ${If} $R0 == '"$INSTDIR\${MAINBINARYNAME}.exe"'
      DeleteRegValue HKCU "${BLINK_RUN_KEY}" "EyeGuard"
    ${ElseIf} $R0 == '"$INSTDIR\${MAINBINARYNAME}.exe" --background'
      DeleteRegValue HKCU "${BLINK_RUN_KEY}" "EyeGuard"
    ${EndIf}
  ${EndIf}
!macroend
