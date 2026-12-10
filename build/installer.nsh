; PuthiFlow NSIS include (used by electron-builder nsis.include)
; Keeps Explorer shell-integration cleanup aligned with src/shell-integration.js.

!macro customInstall
  ; Shell integration is registered by the app at runtime (HKCU, no elevation).
!macroend

!macro customUnInstall
  ; Remove Explorer context-menu verbs registered by PuthiFlow shell integration.
  DeleteRegKey HKCU "Software\Classes\*\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\PuthiFlow.Integration"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.avif\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.avif\shell\PuthiFlow.Convert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.avif\shell\PuthiFlow.Open"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.bmp\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.bmp\shell\PuthiFlow.Convert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.bmp\shell\PuthiFlow.Open"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.gif\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.gif\shell\PuthiFlow.Convert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.gif\shell\PuthiFlow.Open"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jfif\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jfif\shell\PuthiFlow.Convert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jfif\shell\PuthiFlow.Open"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\PuthiFlow.Convert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpeg\shell\PuthiFlow.Open"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\PuthiFlow.Convert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.jpg\shell\PuthiFlow.Open"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.pdf\shell\PuthiFlow.Open"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.png\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.png\shell\PuthiFlow.Convert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.png\shell\PuthiFlow.Open"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.webp\shell\PuthiFlow.Combine"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.webp\shell\PuthiFlow.Convert"
  DeleteRegKey HKCU "Software\Classes\SystemFileAssociations\.webp\shell\PuthiFlow.Open"
!macroend
