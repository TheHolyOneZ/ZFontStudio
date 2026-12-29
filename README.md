<div align="center">

<img src="src-tauri/icons/128x128.png" alt="ZFontStudio app icon" width="110" />

# ZFontStudio

**A free and open-source font editor for Linux, Windows and macOS.**

Draw glyphs, space and kern them, build variable font families from UFO and<br>
designspace sources, and export TrueType, OpenType and WOFF2 fonts.

<br>

[![License: GPL-3.0](https://img.shields.io/badge/License-GPL--3.0-9d8ff4?style=flat-square)](LICENSE)
[![Version](https://img.shields.io/badge/Version-0.4.0-6f63b8?style=flat-square)](https://zsync.eu/zfontstudio/)
[![Platform](https://img.shields.io/badge/Platform-Linux%20%7C%20Windows%20%7C%20macOS-2b2933?style=flat-square)](#download)
[![Languages](https://img.shields.io/badge/Languages-10-4b4570?style=flat-square)](#translations)
[![Built with Tauri](https://img.shields.io/badge/Built%20with-Tauri%20v2-24C8DB?style=flat-square)](https://tauri.app)

<br>

<a href="https://zsync.eu/zfontstudio/#download"><b>Download</b></a>
&nbsp;&nbsp;&nbsp;&nbsp;
<a href="https://zsync.eu/zfontstudio/"><b>Website</b></a>
&nbsp;&nbsp;&nbsp;&nbsp;
<a href="https://github.com/TheHolyOneZ/ZFontStudio"><b>Source code</b></a>
&nbsp;&nbsp;&nbsp;&nbsp;
<a href="CHANGELOG.md"><b>Changelog</b></a>

<br>
<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/glyph-editor-dark.png">
  <img src="docs/screenshots/glyph-editor-light.png" alt="The ZFontStudio glyph editor with the lowercase g of Source Serif 4 open. Nodes, handles, anchors and the vertical metrics are on the canvas, the glyph list is on the left, the glyph inspector on the right, and the text strip below shows the g between other letters." width="920">
</picture>

<sub>Editing the g of Source Serif 4, one of its three masters, with the ear's 11 points selected.</sub>

</div>

<br>

> This is **version 0.4.0**. Installers for Windows,
> macOS and Linux are on [zsync.eu/zfontstudio](https://zsync.eu/zfontstudio/#download)
> and on the [releases page](https://github.com/TheHolyOneZ/ZFontStudio/releases).

## What ZFontStudio is

ZFontStudio is a desktop app for designing typefaces. It works on the same
source files as the established editors, UFO 3 for each master and
designspace for families and variable fonts. It keeps everything it reads,
including lib keys, layers and feature code it doesn't use itself, so a
project can go back and forth between ZFontStudio and other tools without
losing anything. The layout follows the conventions type designers know from
Glyphs, FontLab and RoboFont: a glyph grid for the font, the canvas in the
middle of the glyph view, tools on the left, an inspector on the right and a
text strip at the bottom.

It is the sister app of [ZFontManager](https://github.com/TheHolyOneZ/ZFontManager).
The manager organises the fonts on your computer, the studio makes them.
Both share the same themes and the same lavender accent.

## Features

### Draw and edit outlines

- Pen, shape, knife and measure tools, with snapping, guides, layers, Tunni
  lines and path operations (remove overlap, union, subtract, intersect,
  exclude).
- Rulers along the top and left of the canvas. Drag a guide out of a ruler,
  and drag it back onto the ruler to remove it.
- Cubic and TrueType quadratic curves. Smooth points keep their handles in
  line, and closed contours turn the right way round on their own.
- Components, anchors and accented glyphs built from them.
- Arrow keys nudge by 1, 10 or 100 units, and every change can be undone, per
  glyph or for the whole font, with named steps in the history.
- Outline checks run while you draw and mark spots worth a look, such as
  missing extremes or kinks.

<p align="center">
  <img src="docs/screenshots/outline-checks.png" alt="The R of the Black master of Source Serif 4 in the light theme, with orange markers on the canvas pointing at outline issues and the status bar counting five of them." width="860">
  <br>
  <sub>The light theme, with outline checks on the Black master's R.</sub>
</p>

### The whole font at a glance

- Several fonts can be open at once, each in its own tab with its own undo
  history, view and unsaved changes.
- The font view shows every glyph in a virtualized grid, so even families with
  thousands of glyphs scroll smoothly.
- Filters by category, script and colour mark, plus saved filters of your own.
- The Languages panel knows which letters 246 languages need, shows how
  complete each one is, and adds the missing glyphs in one step.
- Glyph set tools: add, rename, duplicate and delete glyphs.

<p align="center">
  <img src="docs/screenshots/font-view.png" alt="The font view of Source Serif 4 with a dense grid of Latin glyphs, filters for categories, scripts and colour marks on the left, and a language list showing 190 of 245 languages complete." width="860">
  <br>
  <sub>Source Serif 4 in the font view: 1,491 glyphs, with filters and language coverage on the left.</sub>
</p>

### Spacing, kerning and text

- Spacing with metrics keys, kerning with groups and exceptions, and kerning
  suggestions and checks.
- Letters typed into Before and After under the canvas stand next to the glyph
  you are drawing. Each font keeps its own.
- A text view that sets your text straight from the font as you edit, with
  spacing, kerning and waterfall modes, proofing strings that fit the font, and
  your own saved texts, shared or kept per font.
- A feature code editor, plus automatic features such as small caps,
  fractions, figures and stylistic sets from glyph names.

### Variable fonts and interpolation

- **Add a master** turns a font with one master into a variable font. The new
  master starts as a copy, so every point has its partner. The
  [variable font guide](docs/variable-fonts.md) goes through it step by step.
- Axes, masters and instances are added, edited and removed in the Info view
  and saved to the designspace.
- Compatibility is checked live: the status bar tells you whether every glyph
  interpolates.
- The Compare mode of the text view sets the same text in every master and
  every instance, interpolated on the fly.

<p align="center">
  <img src="docs/screenshots/add-master.png" alt="The Make a variable font dialog over the font view: the axis is Weight, Light is at 300, the new master Bold is at 700, and a line shows both positions." width="860">
  <br>
  <sub>Adding a Bold master to a font that only had a Light.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/compare-masters.png" alt="The text view in Compare mode: the pangram Sphinx of black quartz, judge my vow set in the ExtraLight, Regular and Black masters of Source Serif 4, then in six interpolated instances from ExtraLight to Black." width="860">
  <br>
  <sub>Three masters and six interpolated instances, side by side.</sub>
</p>

### Check before you export

The Check view collects what needs attention, grouped by area, with a
thumbnail for every glyph involved and a button that takes you to the fix.

<p align="center">
  <img src="docs/screenshots/check.png" alt="The Check view listing two warnings and three notes for Source Serif 4: a naming mismatch in the font info, six glyphs with contours running the wrong way, and outline notes per master, each with glyph thumbnails." width="860">
  <br>
  <sub>The Check view on Adobe's Source Serif 4 masters.</sub>
</p>

### Export

- Static TrueType and OpenType CFF fonts, variable TrueType fonts, WOFF2 for
  the web, and one static font per instance, interpolated from the masters.
- Overlaps are removed on static exports. OTF fonts get PostScript hints from
  ZFontStudio itself, and TTF fonts are hinted with ttfautohint when it is
  installed.
- Export profiles save a set of formats and options for the next time.
- Every font our tests build passes OpenType Sanitizer. The CFF output is
  written by our own encoder, with subroutines, and comes out within a few
  percent of fontmake's size.

### Beginner mode

Beginner mode walks you to a finished font with fewer tools and plain
explanations. It works on the same files as Type Designer mode, so you can
switch from the title bar at any time.

- Draw a font from scratch.
- Turn your handwriting into a font from a printed template.
- Trace a drawing or a scan.
- Build an icon font from a folder of SVGs, with a CSS file and a cheat sheet.
- Change an open-licence font and give your version a new name.

<p align="center">
  <img src="docs/screenshots/beginner.png" alt="The Beginner mode start screen asking What do you want to make, with five paths: draw a font from scratch, turn your handwriting into a font, trace a drawing or a scan, make an icon font, and change an open-licence font." width="860">
  <br>
  <sub>The five paths of Beginner mode.</sub>
</p>

### Works with ZFontManager

[ZFontManager](https://zsync.eu/zfontmanager/), the font manager from the same
developer, and ZFontStudio find each other when both are running. The status
bar then says Linked to ZFontManager.

- **Test in ZFontManager** builds the font you are working on and installs it
  for testing, so you can type with it in any other app. End test, or closing
  either app, removes it again.
- **Show in ZFontManager** brings ZFontManager forward with your family
  selected.
- **Open in ZFontStudio**, in ZFontManager's family menu, opens an installed
  font here as a UFO.

<p align="center">
  <img src="docs/screenshots/zfontmanager-link.png" alt="ZFontStudio and ZFontManager side by side. ZFontStudio's status bar says Testing Source Serif Master in ZFontManager, and ZFontManager shows the same family in its library, installed for the test." width="860">
  <br>
  <sub>A test install: the font from ZFontStudio, live in ZFontManager's library.</sub>
</p>

The two apps talk over a private connection on your computer. The link
needs ZFontManager 0.20.0 or newer and can be turned off under Settings,
Editor.

### Also included

- Colour fonts: palettes and colour layers per glyph.
- Your own scripts, which use the same API as the built-in modules.
- Autosave and versioned backups.
- An About page in Settings with the version, the licence and links to the
  website, the source code and the developer.
- A command palette (Ctrl + K, ⌘ K on a Mac) for every command, and
  shortcuts you can change.
- The themes of ZFontManager: Ink, Graphite, Darkroom and Blueprint in dark,
  Paper, Letterpress, Riso and Process in light, with your own accent colour,
  corner radius and interface font.
- Reduced motion is respected, and dialogs keep the keyboard inside while
  they are open.

## File formats

| Format | Open | Save or export |
| --- | --- | --- |
| UFO 3 | Yes | Yes. Untouched files stay byte for byte as they were. |
| designspace | Yes | Yes |
| TTF, OTF | Yes, converted to a UFO | Yes, static, variable (TTF) and instances |
| TTC | Yes, pick a font from the collection | No |
| WOFF, WOFF2 | Yes, converted to a UFO | WOFF2 |

When a font is opened, its outlines, names, vertical metrics, embedding
setting and kerning come along, and the licence is checked first. Fonts with
a restricted embedding setting, and the Reserved Font Names of the SIL Open
Font License, are pointed out before you change anything.

## Download

Get ZFontStudio from the download page at
**[zsync.eu/zfontstudio](https://zsync.eu/zfontstudio/#download)** or from the
[GitHub releases page](https://github.com/TheHolyOneZ/ZFontStudio/releases).

| System | Packages |
| --- | --- |
| Windows 10 and 11 | Installer (.exe), MSI, and a portable zip that keeps its settings next to the app |
| macOS | DMG for Apple Silicon and for Intel Macs |
| Linux | AppImage, .deb and .rpm |

The installers are not signed with a paid certificate, so Windows and macOS
ask once before the first start:

- **Windows:** if SmartScreen says it protected your PC, choose More info,
  then Run anyway.
- **macOS:** drag ZFontStudio into Applications and open it. When macOS says
  it cannot verify the app, open System Settings, Privacy & Security, and
  choose Open Anyway.

## Privacy

ZFontStudio works offline. It has no accounts, no telemetry and no update
check, and it never sends your fonts anywhere. Settings, recent files and
backups stay on your computer. The only connection it makes is the link to
ZFontManager, and that never leaves your computer either.

## Building

You need Node.js 24 or newer, pnpm 10.33, a stable Rust toolchain and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```sh
pnpm install
pnpm tauri dev
```

A release build with installers:

```sh
pnpm tauri build
```

To open something straight away, pass its path to the app:
`zfontstudio path/to/Family.designspace`, a `.ufo` folder, or a TTF or OTF
file, which is converted first.

## Checks

```sh
pnpm build          # type check and production bundle
pnpm test           # core and module tests
pnpm i18n:check     # every language has every string
cd src-tauri
cargo test --workspace
```

`pnpm bench` starts the dev server on `bench.html`, which measures the canvas
renderer on its own. `editor-bench.html` on the same server measures the real
glyph editor while dragging thousands of points.

The compile and export tests run OpenType Sanitizer on every font they build
when `ots-sanitize` is on your `PATH`, and the fontspector OpenType profile when
`fontspector` is installed (`cargo install fontspector`). A test that opens a
whole folder of real sources is skipped by default. Run it with:

```sh
ZFS_CORPUS=/path/to/sources cargo test -p zfontstudio-core -- --ignored
```

## How it is built

- [Tauri](https://tauri.app) v2 with React and TypeScript for the interface,
  and Rust for the font core.
- [norad](https://github.com/linebender/norad) reads UFO and designspace files.
  Saving uses our own writer, which keeps each file's formatting, so only the
  glyphs you touched show up in a diff.
- [fontc](https://github.com/googlefonts/fontc) compiles TrueType and variable
  TrueType fonts. For OpenType CFF, our own writer replaces the TrueType
  outlines with compact Type 2 charstrings and subroutines.
- [harfrust](https://github.com/harfbuzz/harfrust) shapes the fonts we export
  in our tests, to check that kerning and mark positions match the sources.
- [linesweeper](https://github.com/jneem/linesweeper) removes overlaps and does
  the path operations.
- [kurbo](https://github.com/linebender/kurbo) turns stroked SVG paths into
  outlines, so line-drawn icon sets import as real shapes.
- [brotli](https://github.com/dropbox/rust-brotli) and
  [flate2](https://github.com/rust-lang/flate2-rs) pack and unpack WOFF2 and
  WOFF fonts.
- The language data comes from the exemplar characters of
  [Unicode CLDR](https://cldr.unicode.org).

The app has two modes on one core. Every tool, panel and command is a module
that registers itself with the core, and scripts use the same API the modules
use.

| Path | What lives there |
| --- | --- |
| `src/core` | Document store, undo history, module registry, settings, shortcuts. No React, no Tauri. |
| `src/shell` | The window frame. It renders whatever the registry holds. |
| `src/modules` | One folder per module: font view with filters and languages, glyph editor with its transform and layers panels, shape, knife and measure tools, glyph set (add, rename, duplicate, delete), glyph info, text view with proofs, font info with vertical metrics, axes, masters and instances, adding masters and axes, feature code editor, kerning check and suggestions, accented glyphs, automatic features, interpolation status, export and export profiles, settings, workspaces, backups, palette and more. Modules only use `src/core/api.ts`. |
| `src/locales` | Interface strings in ten languages. |
| `src-tauri/crates/zfontstudio-core` | Project loading, byte-faithful saving, outlines, path booleans, export staging. |
| `src-tauri/crates/zfontstudio-compile` | fontc, export (overlaps, flags, file names) and the CFF writer. |
| `src-tauri/crates/zfontstudio-shape` | Shaping with harfrust. |
| `src-tauri/crates/zsync-font-bridge` | The local link to ZFontManager: presence files, a token-checked socket or named pipe, and `zfontstudio://` links. On by default, with a switch in Settings. |
| `src-tauri/fixtures` | Test sources, each with its licence. `fixtures/web` holds MutatorSans compiled to TTF, OTF, WOFF and WOFF2 for the font opening tests. |
| `docs` | The scripting guide, the variable font guide and the screenshots in this README. |

## Translations

English, Deutsch, Español, Français, Magyar, Português (Brasil), Русский, 日本語,
简体中文 and 繁體中文. Strings live in `src/locales/*.json`, and
`pnpm i18n:check` lists anything missing.

## Author

ZFontStudio is made by [TheHolyOneZ](https://github.com/TheHolyOneZ). More
projects, ZFontManager among them, are on [zsync.eu](https://zsync.eu).

## Licence

Copyright © 2026 TheHolyOneZ.

ZFontStudio is free software: you can use, share and change it under the
terms of the [GNU General Public License, version 3](LICENSE) (GPL-3.0-only).
A changed version you pass on has to stay under the same licence, with its
source code. The fonts, icons and libraries listed under Credits keep their
own licences.

## Credits

- [Inter](https://rsms.me/inter/) by Rasmus Andersson, SIL Open Font License 1.1, for the interface.
- [Lucide](https://lucide.dev) icons, ISC License.
- [MutatorSans](https://github.com/LettError/mutatorSans) by Erik van Blokland,
  MIT License, used as a test fixture in `src-tauri/fixtures/mutatorsans`.
- [Source Serif 4](https://github.com/adobe-fonts/source-serif) by Frank
  Grießhammer for Adobe, SIL Open Font License 1.1, shown in the screenshots.
- [GSAP](https://gsap.com) by GreenSock for the interface motion, under its
  Standard "no charge" license.
- [React Bits](https://reactbits.dev) by David Haz, MIT License with the
  Commons Clause, for the variable-font specimen on the start screen
  (`src/ui/bits/VariableProximity.tsx`, adapted to our theme).
- [Noto Serif](https://notofonts.github.io) by Google, SIL Open Font License
  1.1. The outlines of its Z and s are the start animation's mark, in
  `src/modules/intro/mark.ts`.
- [Unicode CLDR](https://cldr.unicode.org) exemplar characters, Unicode License v3,
  in `src/core/languageData.ts`.
- The fontations, fontc, norad, harfrust and linesweeper projects, whose work the font core is built on.
- [OpenType Sanitizer](https://github.com/khaledhosny/ots) and
  [fontspector](https://github.com/fonttools/fontspector), which check every exported font in our tests.
