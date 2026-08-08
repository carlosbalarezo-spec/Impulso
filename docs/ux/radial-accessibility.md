# Radial accessibility

The Identity ring is a visual navigation instrument with a complete semantic
equivalent. The SVG is `aria-hidden`; it never becomes an inaccessible canvas.

## Controls and order

- Every visible sector label is a native `button` in configuration order.
- Tab follows the semantic clockwise order.
- Enter and Space use native button activation.
- Arrow keys move focus to the previous or next sector without removing normal
  Tab behavior.
- Visible focus uses a high-contrast three-pixel outline.
- The breadcrumb is a named `nav` with `aria-current="page"`.
- Back is a native button and native browser Back is synchronized with URL
  presentation state.

## Equivalent information

Every sector accessible name includes:

1. the complete Spanish label;
2. its status in words;
3. whether it opens a child ring or terminal detail.

The DOM also contains a visually hidden linear list of the current ring and its
text statuses. Sector color is redundant with a symbol, line/pattern treatment,
visible label, and accessible status:

| Status | Symbol | Additional visual treatment |
| --- | --- | --- |
| Evidencia suficiente | ✓ | solid green boundary |
| Inferencia | ◐ | dashed blue boundary |
| Pendiente | ? | dotted amber boundary |
| Contradicción | ! | thick red boundary |
| Revisión requerida | ◆ | purple long-dash boundary |
| Aprobado | ● | solid lime boundary |

## Context focus

Opening terminal detail focuses its heading. Escape closes it. Closing returns
focus to the sector that opened it. The desktop panel is a named region; on
mobile the same region is visually presented as a bottom sheet without changing
its semantic content.

Long evidence, original interview turns, and version provenance use native
`details` and `summary` for progressive disclosure. Forms keep explicit labels,
error messages use `alert`, and successful/background work uses polite live
status.

## Motion and contrast

The ring never rotates continuously and no animation communicates workflow
progress. The reduced-motion media query reduces transitions and the sheet
entrance to effectively zero. Text and focus colors are defined against the
dark editorial surfaces; final manual contrast inspection remains part of the
Alpha 0.2 browser protocol.

## Keyboard protocol

1. Tab from the skip link to Profile and provider settings.
2. Tab into the first radial sector.
3. Traverse with Tab and with arrow keys.
4. Activate a child ring with Enter.
5. Confirm breadcrumb and Back focus order.
6. Activate a terminal with Space.
7. Confirm focus enters the panel and Escape restores it.
8. Reach ReviewTask controls without using a pointer.
