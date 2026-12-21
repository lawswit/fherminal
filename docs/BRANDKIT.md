# FHErminal Brand Kit

![FHErminal logo](brandkit/logo-main.svg)

**Brand:** FHErminal  
**Concept:** A terminal-first confidential wallet. The prompt mark `>_` inside a sealed terminal panel represents encrypted amounts operated from the command line.  
**Positioning:** Confidential onchain finance for operators and AI agents, with honest privacy boundaries.  
**Tagline:** amounts encrypted · addresses honest

## Official communication identity

**[Contact Private – Submit via Security and Quality](https://github.com/lawswit/fherminal/security)**

GitHub is the public publication channel for Security and Quality information and documentation. Do not publish personal or secret contact information. Security reports follow [SECURITY.md](../SECURITY.md).

## Logo

![Primary logo](brandkit/logo-main.png)

![Logo mark](brandkit/logo-mark.svg)
![Monochrome logo](brandkit/logo-mono.svg)

- Primary: `brandkit/logo-main.svg` / `.png`
- Mark / alternative: `brandkit/logo-mark.svg` / `.png`
- Monochrome: `brandkit/logo-mono.svg`
- Favicon: `brandkit/favicon.svg`, `favicon.ico`, `favicon.png`, `apple-touch-icon.png`
- Clear space: at least the height of the prompt chevron on every side.
- Minimum size: primary logo 140 px wide; mark 24 px.
- Do not stretch, rotate, recolor outside the palette, add shadows, place on busy imagery, or separate the tagline from the primary lockup in formal use.

## Color palette

![Color palette](brandkit/color-palette.svg)

| Token | HEX | Use |
|---|---|---|
| Void | `#050807` | Page background |
| Panel | `#0B120E` | Cards and terminal panels |
| Border | `#1E3A2A` | Dividers and panel outlines |
| Phosphor | `#35F28A` | Primary action, live/verified state |
| Amber | `#F5B544` | Guard, warning, BNB accent |
| Magenta | `#E84FD8` | Sealed/confidential state only |
| Mist | `#E8FFF1` | Primary text |
| Sage | `#9DB8A8` | Secondary text |

Use phosphor for one primary action per view. Amber means guard or caution. Magenta is reserved for sealed state. Never use color alone to communicate status; pair it with text or an icon.

## Typography

- Display and UI: system sans (`Inter`, `system-ui`, sans-serif when available).
- Terminal, code, hashes, amounts: `ui-monospace`, `SFMono-Regular`, `Menlo`, `Consolas`, monospace.
- Headings: bold, tight tracking. Body: regular, 1.6 line height. Labels: uppercase monospace with letter spacing.

## Icon style

![Illustration](brandkit/illustration-terminal.svg)

Outline icons, 2 px stroke, rounded caps and joins, geometric terminal metaphors: prompt, seal, shield, key, ledger, eye-off. Avoid filled emoji-style icons and generic padlock clip art.

## Design system and UI components

![UI components](brandkit/ui-components.svg)

Tokens are available as [`brandkit/tokens.css`](brandkit/tokens.css) and [`brandkit/tokens.json`](brandkit/tokens.json).

- Buttons: 12 px radius, phosphor fill for primary, amber outline for guard actions, dark fill for secondary.
- Panels: Void/Panel background, 1 px Border outline, 16–24 px radius.
- Inputs: monospace, dark fill, visible focus ring in Phosphor.
- Status chips: text plus color; LIVE, SEALED, GUARD, SIMULATION must remain explicit.
- Motion: subtle, respect `prefers-reduced-motion`, never animate amounts in a way that implies plaintext exposure.

## Usage examples

```html
<link rel="icon" href="brandkit/favicon.svg">
<img src="brandkit/logo-main.svg" alt="FHErminal">
```

```css
@import url("brandkit/tokens.css");
.button-primary { background: var(--fh-phosphor); color: var(--fh-void); }
```

## Voice

Direct, technical, honest about boundaries. Say what is encrypted, what remains public, and who can decrypt. Never claim sender/recipient hiding when addresses and timing remain public.

**[Contact Private – Submit via Security and Quality](https://github.com/lawswit/fherminal/security)**
