# PuthiFlow Brand Guidelines

## Brand
- Product name: **PuthiFlow**
- Category: PDF reader and document productivity application
- Tagline: **Your Documents. Your Flow.**
- Brand idea: Bengali literary heritage expressed through a clear, modern document workflow.

## Identity concept
The mark combines an open book with upward-flowing page shapes. It represents reading, knowledge, document handling, and forward movement. Use the supplied SVG as the canonical source; do not redraw it independently.

## Color tokens
| Token | Hex | Usage |
|---|---|---|
| Navy | #06264D | Primary brand, dark surfaces |
| Ink | #0A2547 | Primary text |
| River Blue | #078FCB | Primary action, links |
| Flow Blue | #1767E8 | Accent gradient |
| Book Orange | #FF9A32 | Small highlight only |
| Paper | #F7F9FC | Main light surface |
| Slate | #40536A | Secondary text |
| Border | #DCE5EF | Dividers and outlines |

## Typography
- UI: Inter, Segoe UI, system sans-serif
- Bengali: Noto Sans Bengali, fallback to system Bengali fonts
- Wordmark: use the supplied SVG artwork; do not recreate it with arbitrary font weights.

## Logo usage
- Use `puthiflow-logo.svg` on light backgrounds.
- Use `puthiflow-mark.svg` for square app/icon placements.
- Keep clear space equal to at least 12% of the mark width.
- Do not stretch, recolor, rotate, add shadows, or place on low-contrast backgrounds.
- Preserve the original SVG files as the canonical vector masters.

## Banner
- File: `assets/brand/puthiflow-banner.svg` (1600 × 480).
- Use it for the README hero, release notes and store listings.
- Keep the left third free of extra marks; the logo lockup sits there.
- The banner is static. Use the animated logo when the surface needs movement.

## Animated logo
- File: `assets/brand/puthiflow-logo-animated.svg` (1120 × 300, same lockup as the light wordmark).
- Motion: a soft glow behind the mark, a light sweep across the mark, and a slow float on the page shapes.
- The file carries its own CSS animation and stops on `prefers-reduced-motion: reduce`.
- Place it in the empty state, launch and help screens. Do not loop it in the top bar.
- Do not redraw the lockup; edit the motion only inside this file.

## UI icon set
- One sprite lives at the top of `src/index.html`: `<svg id="pf-icon-sprite">`. Every glyph in the window comes from it, including the top bar (menu, refresh, file, folder, save).
- 33 symbols of 24 × 24, grouped in the sprite by job:
  - Window chrome: `pf-menu`, `pf-refresh`
  - Documents: `pf-folder`, `pf-file`, `pf-save`
  - Page tools: `pf-merge`, `pf-plus`, `pf-minus`, `pf-swap`, `pf-trash`
  - Images and export: `pf-image`, `pf-image-pdf`, `pf-pin`, `pf-export`, `pf-export-all`
  - Editor tools: `pf-pointer`, `pf-select`, `pf-highlight`, `pf-underline`, `pf-strikeout`, `pf-draw`, `pf-text`, `pf-edit-text`, `pf-note`, `pf-sign`
  - Navigation: `pf-print`, `pf-close`, `pf-chevron-left`, `pf-chevron-right`, `pf-chevron-up`, `pf-chevron-down`, `pf-fit`, `pf-rotate`
- Use it as `<svg class="ico" aria-hidden="true"><use href="#pf-name"></use></svg>`.
- Size comes from the class, not the symbol: `ico` 16px (top bar, toolbar), `si-ico` 17px (sidebar), `mi-ico` 18px in a 22px column (menu).
- Stroke is 1.8px and follows `currentColor`; never hard-code a colour in an icon.
- Do not use emoji as interface icons.

## Windows icon exports
- Generator: `generate_icon.py` at the project root.
- Source: `assets/brand/puthiflow-mark.svg`.
- Rasterizer: installed Google Chrome or Microsoft Edge headless renderer.
- Python dependency: Pillow.
- PNG exports: `assets/brand/icon-pngs/puthiflow-icon-{16,24,32,48,64,128,256,512}.png`.
- Windows ICO: `assets/brand/puthiflow.ico`, containing 16, 24, 32, 48, 64, 128 and 256 px frames.
- Regenerate after changing the SVG: `python generate_icon.py`.
- The generator validates dimensions and confirms each output contains non-blank artwork.
- Do not rename a PNG to `.ico`; regenerate the actual multi-resolution ICO.

## Application integration
- Electron BrowserWindow icon: `src/main.js` -> `assets/brand/puthiflow.ico`.
- Electron Forge packager icon: `forge.config.js`.
- electron-builder Windows/NSIS icon: `package.json` -> `build.win.icon`, installer and uninstaller icon settings.
- Renderer favicon and header mark: `src/index.html` -> `puthiflow-mark.svg`.
- Keep these references aligned with the canonical asset names.

## Product naming
- PuthiFlow Reader
- PuthiFlow Editor
- PuthiFlow Cloud
- PuthiFlow AI
- PuthiFlow Workspace

## Accessibility
- Maintain WCAG AA contrast for UI text and controls.
- Do not use Book Orange as the only indicator of state.
- Provide accessible names for icon-only controls.

## Legal status
PuthiFlow is a working brand name. Trademark clearance, domain registration, and app-store namespace checks are separate tasks; no rights or registrations are implied by these assets.
