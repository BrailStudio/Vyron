; VYRON branded installer hooks (Brail Studio)
; This file is included by electron-builder's NSIS template.

!macro preInit
  ; Record the install folder for the current user so the app and uninstaller agree.
  SetRegView 64
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$INSTDIR"
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "$INSTDIR"
!macroend

!macro customInstall
  DetailPrint "VYRON by Brail Studio installed to $INSTDIR"
  DetailPrint "Existing VM files, virtual disks, and VYRON settings were not changed."
!macroend

!macro customUnInstall
  ; VYRON keeps VM data and settings by default.
  ; This hook never deletes VM folders, virtual disks, or %APPDATA%\VYRON.
  ; The in-app uninstall wizard handles optional VM deletion with explicit confirmation.
  IfSilent vyron_uninstall_done
  MessageBox MB_OK|MB_ICONINFORMATION "VYRON application files were removed.$\r$\n$\r$\nYour virtual machines, virtual disks, and VYRON settings were kept.$\r$\n$\r$\nTo remove VM data, run the Uninstall VYRON wizard inside the app before you uninstall, or delete the files manually."
  vyron_uninstall_done:
!macroend
