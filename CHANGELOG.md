# Changelog

All notable changes to ZFontStudio are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/).

## [0.4.0] — 2026-12-29

A font with one master can now become a variable font inside the app, with
new commands for masters and axes and a guide that explains the steps.

### Added

- **Add a master.** For a font that is a single UFO, it asks what changes
  between the masters (weight, width, optical size, slant, italic or an axis of
  your own) and where the two sit, then makes the designspace for you. The new
  master starts as a copy of the one you have, with its spacing, kerning,
  groups and features, so everything interpolates from the start. It is in the
  font view next to the search field, in the Info view and in the command
  palette, in Type Designer mode. Reported by webbxplorer-personal. (#5)
- **More masters and axes.** In a designspace, Add a master copies any master
  to a new position and widens the axis when needed. Add an axis gives every
  master the default value first. Both can be undone, and a new master can be
  exported before you save. Reported by
  webbxplorer-personal. (#5)
- **Remove a master or an axis.** In the Info view. The UFO of a removed master
  stays in its folder. The default master, and axes that masters or rules use,
  can't be removed.
- **A guide to variable fonts.** It covers masters, axes and instances, the
  first Bold, and what to do when a glyph does not interpolate. Read the guide
  in the Info view opens it. Reported by webbxplorer-personal. (#5)

### Fixed

- **Saving after an instance was removed.** Removing an instance, saving, and
  then changing the designspace again could stop the next save with an error or
  write the change to the wrong instance.

## [0.3.0] — 2026-12-15

Rulers on the glyph canvas, guides you pull out of them, and Before and After
text that each font keeps for itself.

### Added

- **Rulers.** The glyph canvas has rulers along the top and left edge, in font
  units, with a mark that follows the pointer. Drag down from the top ruler for
  a horizontal guide or across from the left ruler for a vertical one. Guides
  land on whole units. Drag a guide back onto a ruler to remove it, in one undo
  step. Ctrl + R shows or hides the rulers (⌘ R on a Mac), and Settings has the
  same switch. Contributed by kodebuds. (#4)
- **Show or hide guides.** A command in the palette and a setting. Hidden
  guides can't be picked, moved or snapped to by accident, and adding a guide
  shows them again. Contributed by kodebuds. (#4)
- **Right-click ends a pen path.** While drawing with the pen, a right click
  finishes the open path, the same as Esc or Enter. Contributed by
  kodebuds. (#4)

### Changed

- **Before and After text per font.** Each open font keeps its own text in the
  two fields under the canvas, also after a restart. A small button next to
  them empties both. With both fields empty, the preview strip still shows the
  glyph between H and O, or n and o. Contributed by kodebuds. (#4)

### Fixed

- **A failed start shows what went wrong.** When ZFontStudio hit an error while
  starting, its window never appeared and the app kept running unseen. It now
  opens with the error and a Close button. Contributed by kodebuds. (#4)

## [0.2.0] — 2026-12-13

Open several fonts at once, each in its own tab. This version also adds
Malayalam, a way to hide everything drawn on top of a glyph, and better
sample texts.

### Added

- **Document tabs.** Every font opens in its own tab under the title bar and
  keeps its unsaved changes, undo history, glyph and view while you work in
  another one. Ctrl + W closes a tab (⌘ W on a Mac), Ctrl + Tab and
  Ctrl + Shift + Tab move between tabs, and the plus button opens or creates a
  font. Closing a tab or the window asks first when something is not saved,
  whichever tab it is in. Contributed by kodebuds. (#2)
- **Malayalam.** The Languages panel covers 246 languages. Malayalam counts as
  complete with its letters, vowel signs and chillu letters, and the font view
  has a Malayalam script filter. Contributed by kodebuds. (#2)
- **Hide points, handles, anchors and checks.** Ctrl + H, or the anchor button
  in the middle of the status bar, leaves only the filled glyph. Press it again
  and what you had on before comes back. Anchors also have their own setting.
  Contributed by kodebuds. (#2)
- **Sample texts per font.** Saved texts can be shared by all fonts (Global) or
  kept with the open font (Local), and the groups in the panel fold away.
  Contributed by kodebuds. (#2)
- **Letter shortcuts for the views.** Ctrl + F opens the font view, Ctrl + G the
  glyph view and Ctrl + T the text view. The number shortcuts still work.
  Contributed by kodebuds. (#2)

### Changed

- **Proofing texts fit the font.** The list only shows lines the font can set,
  and adds its own capitals, small letters, figures, punctuation and accented
  letters. Contributed by kodebuds. (#2)

### Fixed

- **Crash recovery keeps your latest edits.** Once a glyph had unsaved changes,
  further edits to it were left out of the recovery file until another glyph
  was changed, so a crash could bring back an older state.

## [0.1.1] — 2026-12-01

### Fixed

- **ZFontStudio opens on macOS.** In 0.1.0 it closed right after launch on
  Macs: one of its small icons was saved with 16 bits per colour, and macOS
  refused it as the window icon. All icons now use 8 bits per colour, and a
  test keeps it that way. Reported by ryadhiprasetya. (#1)

## [0.1.0] — 2026-11-30

The first public release. It opens UFO and designspace sources and
converts TTF, OTF and WOFF fonts, edits outlines, spacing and kerning,
builds accented glyphs, checks and previews interpolation, saves everything
back without disturbing the rest of the files, and exports TTF, OTF and
WOFF2 fonts, variable fonts and instances. Beginner mode leads to a
finished font in five guided paths, and with ZFontManager running, a font
can be tried in any other app while you work on it.

### Added

- **Open UFO and designspace sources.** Open a `.designspace` file or a `.ufo`
  folder from the start screen, with Ctrl + O and Ctrl + Shift + O (⌘ on a
  Mac), or by passing the path when starting the app. Picking any file inside
  a UFO opens that UFO. The status bar shows the family, the number of masters
  and the number of glyphs.
- **Damaged sources still open.** When a UFO lists a layer whose folder is
  missing, ZFontStudio opens the rest and says which layer was skipped,
  instead of refusing the whole font.
- **Glyph editing.** Pick a glyph from the list on the left, which follows the
  font's own glyph order and can be searched by name, character or code
  point. The Select tool (V) moves nodes and handles by dragging, with Shift
  to keep the move straight; Shift-click adds to the selection, dragging on
  empty space draws a selection box. Clicking a line selects its two ends so
  the segment can be dragged, a double-click on a line selects the whole
  contour, and a double-click on a point switches it between smooth and
  corner (Enter does the same for the selection). Alt-click on a line adds a
  point there without changing the shape, on cubic and TrueType curves
  alike. With Shift, a handle turns in steps of 45 degrees. The Pen tool (P)
  draws corners with a click and curves with a drag, closes the contour when
  you click its first point (turning it the right way round, so outer
  shapes and counters never need fixing), picks an open path up again at either end, and
  adds a point when you click a line. Smooth points keep their handles in
  line. Arrow keys nudge by 1 unit, with Shift by 10
  and with Ctrl by 100 (⌘ on a Mac). Delete removes the selected points.
- **Moving around the canvas.** Scroll to pan, Ctrl + scroll or a pinch to
  zoom at the pointer, hold Space and drag to pan, and Ctrl + 0 fits the
  glyph. Ctrl + Shift + F turns the fill on and off.
- **Undo for every change**, per glyph and for the whole font, with Ctrl + Z
  and Ctrl + Shift + Z (Ctrl + Y also works on Windows). Each drag, nudge or
  pen stroke is one step with a clear name, such as "Move 3 points". In the
  glyph view, undo steps back through that glyph's own changes; in the font,
  text and info views it steps back through the whole font. Steps that add,
  rename or delete glyphs are always taken back as a whole.
- **Saving that leaves the rest alone.** Ctrl + S writes only the glyphs and
  files that changed, in the exact style the file already had, so a version
  control diff shows your edit and nothing else. Every save first copies the
  files it replaces into a dated backup folder; the last 20 are kept.
  "Restore an earlier version…" lists them and brings the font back to how
  it was before any of those saves, after backing up the current files, so a
  restore can itself be undone.
- **Nothing lost in a crash.** Unsaved changes are kept in a recovery file
  two seconds after each edit. If the app closes unexpectedly, the next time
  the font opens a bar offers to restore them. Closing the window or opening
  another font with unsaved changes asks first, and the title bar shows a dot
  while changes are unsaved.
- **Export to TTF and OTF.** Ctrl + E exports a static TTF for every master,
  with overlaps removed. "Export static OTFs…" in the command palette does
  the same with PostScript (CFF) outlines, compacted with subroutines so the
  files are about as small as fontmake's. Ctrl + Shift + E builds one
  variable TTF from a designspace with two or more masters, with the overlap
  flags Apple's renderer needs. Every export includes unsaved changes without
  saving them, and never touches the source files. The fonts pass OpenType
  Sanitizer and the fontspector OpenType checks.
- **Font view.** Ctrl + 1 shows every glyph as a grid with a size slider,
  for any master. Filters on the left narrow it to uppercase, lowercase,
  figures, marks, unencoded glyphs, unsaved changes or a colour mark, with a
  count for each. Click, Shift-click and Ctrl-click select (⌘ on a Mac), the
  arrow keys move, typing a character jumps to its glyph and Enter opens it.
- **Glyph info panel.** The panel on the right opens with the glyph itself
  drawn from the font, inside its advance width, on the baseline with the
  x-height, cap height, ascender and descender, and the left and right side
  bearings measured on it. Below it are the glyph's code points, side
  bearings and width, all editable and laid out under the parts they
  change, plus its metrics keys (folded away until a glyph has some), colour
  mark, components, anchors, outline checks and a note. Code points apply to every
  master and refuse one that another glyph already uses. With several glyphs
  selected, one click sets their colour mark.
- **Outline checks.** Open contours, duplicate points, contours running the
  wrong way, missing extreme points, tiny segments, kinks and lines that are
  almost straight show as markers in the glyph view and are counted in the
  glyph info panel. "Show or hide outline checks" in the command palette
  turns the markers off and on.
- **Components and anchors.** Click a component to select and drag it, or
  double-click it to open its base glyph. The glyph info panel moves,
  decomposes and adds components (refusing ones that would point back at the
  glyph itself), and adds, renames, moves and removes anchors. "Add anchor"
  picks the usual name and places it on the cap height or x-height.
- **Accented glyphs.** "Add accented glyphs…" builds characters such as
  Ä, é or ǘ in every master from the base letter and marks, placed by the
  anchors where they exist and above or below the letter where they do not.
  It uses dotless i and j under top marks and `.case` marks on capitals, and
  stacks a second mark on the first. Glyphs that are already in the font are
  never touched, and the list says why a character could not be built.
  "Rebuild the selected accented glyphs" puts their marks back in place
  without touching glyphs drawn by hand.
- **Text view.** Ctrl + 3 sets your own text in the font, with kerning, line
  wrapping and `/name` for glyphs without a character, line height and
  tracking. Double-click a glyph to open it. Waterfall sets the text from 8
  to 128 points, and Compare sets it in every master and instance, one
  under the other.
- **Spacing and kerning in text.** In Spacing mode each glyph shows its side
  bearings and width; Alt + Left or Right changes the left side and Ctrl +
  Left or Right the right side (⌥ and ⌘ on a Mac), with Shift for steps of
  10. In Kerning mode Alt + Left or Right kerns the selected glyph against
  the next one. Edits go to the group pair that applies, or to the kerning
  groups for a new pair; tick "Exception for these glyphs" to kern just the
  two glyphs. A list of every pair can be filtered and sorted, and clicking a
  pair sets it in the text, ready to kern. Tick "In every master" to kern
  the pair in all masters in one step. Saving writes only the changed
  pairs.
- **Kerning groups.** The glyph info panel shows and edits a glyph's group
  for its left and right side, for one glyph or a whole selection, in every
  master, with the existing groups offered as you type. A group that no
  longer has members is removed unless pairs still use it.
- **Metrics keys.** Left, width and right keys such as `=H`, `=|n`,
  `=o+10` or `=40` tie a glyph's spacing to another glyph. They are stored
  where Glyphs and glyphsLib keep them, apply as soon as they are typed, and
  "Apply metrics keys" updates the selected glyphs or the whole font in the
  right order. The panel says when a glyph's spacing no longer matches its
  keys, and what is wrong with a key that cannot work.
- **Font info.** Ctrl + I edits the family name, version, units per em,
  designer, foundry, copyright, trademark and licence for all masters, and
  the style name and vertical metrics of each master. Fields that differ
  between masters are named, and impossible values are refused with a
  reason.
- **Vertical metrics.** Info shows the typo, hhea and Windows values that
  set line spacing in other apps, names the glyphs that reach highest and
  lowest, and warns when glyphs would be cut off in Windows apps, when macOS
  and Windows would space lines differently, or when USE_TYPO_METRICS is
  missing. "Compute" fills in values that agree with each other and clip
  nothing. New fonts start with such values.
- **Automatic features.** Exports add the OpenType features that follow
  from glyph names: ligatures such as `f_f_i`, small caps from `.sc`, case
  forms from `.case` or `.cap`, fractions, numerators, denominators,
  superiors and inferiors, old-style and tabular figures, the slashed zero,
  and stylistic sets and character variants from `.ss01` or `.cv01`. A
  feature you wrote yourself always wins, also when it sits in a file your
  `features.fea` includes, and nothing is written into your `features.fea`.
- **Feature code editor.** Ctrl + 4 opens the OpenType feature code of each
  master with syntax colouring and line numbers. The code is checked by the
  same compiler that builds the fonts while you type, includes and the
  designspace axes taken into account, and every problem is underlined and
  listed with its line and column; clicking one jumps there. Glyph names,
  keywords and classes complete as you type. Undo and redo work inside the
  editor and in the history, and the features the export will add on its
  own are shown underneath, read only.
- **Interpolation check.** Every glyph is compared across the masters:
  missing contours, points in other places, other components or anchors,
  contours that run the other way, start points that make a shape twist and
  contours in another order. The status bar counts the glyphs that do not
  interpolate and opens them in the font view, the "Does not interpolate"
  filter lists them, and the glyph info panel names each problem with a
  one-click fix where there is one: reverse a contour, match the start point
  or match the contour order. A glyph left out of a sparse master is noted,
  not counted as a problem.
- **Live design-space preview.** In the text view, Location shows any
  master, any instance or a custom location with a slider per axis, and the
  text follows as you drag, with kerning and the designspace's substitution
  rules applied. The results match fontTools, sparse support layers
  included.
- **Axes, masters and instances.** For a designspace, Info also edits each
  axis's range, its mapping from app values to design units and whether it
  is hidden, every master's location, and the instances: add, rename, move
  and remove them. Saving changes only the lines that changed in the
  `.designspace` file; comments, unknown elements and formatting stay as
  they were.
- **Export instances.** "Export instances as TTF…" and "…as OTF…" build one
  static font per instance from the masters, with interpolated outlines,
  kerning and vertical metrics, the instance's names and weight class, the
  designspace rules and the automatic features.
- **Kerning check.** In the kerning text view, Kerning tools checks every
  pair of the master shown, groups resolved, without holding up the app:
  pairs that make two glyphs collide (with the worst glyph pair and by how
  many units they overlap), pairs that change nothing, pairs so small that
  removing them moves the glyphs by less than half a percent of the em,
  pairs that name missing glyphs or groups, and glyphs that sit in two
  groups on the same side. Clicking a finding shows the pair in the text
  view, and the pairs that can go are removed one by one or all at once,
  in one undo step. A Source Serif master, 6,793 pairs covering 216,455
  glyph pairs, is checked in half a second.
- **Kerning suggestions.** The Suggest tab learns from the pairs you have
  kerned among letters and punctuation and lists the clearest missing ones
  with a starting value, for glyph sides you have not kerned yet. It says
  how far its values were from yours on your own pairs, and needs at least
  30 of them to start. Suggestions are added one by one or all at once.
- **Open TTF, OTF, TTC, WOFF and WOFF2 fonts.** "Open a font file…" turns
  a TrueType or OpenType font into a UFO next to it and opens that. Web
  fonts are unpacked first (WOFF2 glyph and metrics transforms included),
  and for a font collection you pick which font to open. TrueType outlines
  keep every point, quadratic curves and composite glyphs included;
  PostScript outlines come in as cubic curves. Names, vertical metrics,
  the embedding setting and the kerning come along, with kerning classes
  turned into groups that give exactly the same values; other OpenType
  features are not converted, and the report says so. Before converting,
  the licence is checked: a restricted embedding setting, a licence that
  does not read as an open one, a variable font of which only the default
  is opened, and the Reserved Font Names of the SIL Open Font License are
  shown first. When the font sits in a folder you can't write to, such as
  the system fonts folder, the UFO goes into a ZFontStudio folder in your
  Documents instead, and the report names the folder. A font passed when
  starting the app, or opened with ZFontStudio from a file manager, is
  converted the same way.
- **Works with ZFontManager.** With
  [ZFontManager](https://zsync.eu/zfontmanager/) 0.20.0 or newer running,
  the status bar says Linked to ZFontManager and the command palette gains
  Test in ZFontManager and Show in ZFontManager. Test in ZFontManager builds
  the font and installs it for testing, so you can type with it in any app;
  End test in the status bar, closing ZFontStudio or closing ZFontManager
  removes it again. Show in ZFontManager brings ZFontManager forward with
  the family selected. In ZFontManager, Open in ZFontStudio on a family
  opens it here, converted to a UFO like any other font file. The two apps
  talk over a private connection on your computer that only they can use;
  nothing goes over the network. It can be turned off under Settings,
  Editor, ZFontManager link.
- **Color fonts.** "Make a color font" adds a palette, and the Color
  panel in the glyph view edits colors (with opacity), extra palettes and
  the color layers of each glyph: each layer is a glyph of its own, drawn
  in one palette color or the text color, from back to front. "Add layer"
  makes a new layer glyph from the current outline in every master. Color
  glyphs show in color on the canvas, in the font view and in the text
  view, and export as COLR and CPAL tables in TTF and OTF. Layers that
  point at missing glyphs or colors show up in the Check view. COLRv1
  paint graphs already in a font are kept and exported unchanged.
- **Hinting.** Exported fonts are hinted unless you turn it off in the
  command palette. OTF fonts get PostScript hints from ZFontStudio itself:
  alignment zones and standard stems measured from the letters (values
  set in Info are kept), and stem and edge hints for every glyph. TTF
  fonts are hinted with ttfautohint when it is installed; the export
  message says when it is not, and variable fonts stay unhinted.
- **Scripts.** A script panel (palette: "Show or hide scripts") runs
  JavaScript or TypeScript against the open font: every master, its
  glyphs, info, kerning and groups, plus the selection, `print()` and app
  commands. Scripts run in a worker with no access to files or the
  network, everything they change becomes one undo step, an error stops
  them with the line number and changes nothing, and they are stopped
  after 30 seconds. Saved scripts stay in the app settings. The API is
  described in `docs/scripting.md`.
- **Check view (Ctrl+5).** A font-wide check lists errors, warnings and
  notes, grouped by area (font info, design space, outlines, components,
  characters and names, kerning, colour), with a filter by severity. Every
  glyph concerned is shown drawn from its own master, so you see the
  problem before opening it; click one to open it in the right master. A
  font without problems gets a short drawn check mark instead of a list. It looks at names, units per em, vertical metrics and
  glyphs cut off by the Windows ascent or descent, missing .notdef and
  space, code points used twice, glyph names font files do not allow,
  missing or looping components, open and reversed contours, glyphs with
  a code point but nothing drawn, combining marks with a width, kerning
  that points at missing glyphs, axis ranges OpenType does not allow,
  missing default masters, duplicate instances, a missing Regular
  instance, and glyphs that do not interpolate. Findings shared by
  several masters are shown once. The status bar shows the count and
  opens the view.
- **Export asks first when the check finds errors** that would make the
  export fail or come out wrong: show the problems, export anyway or
  cancel. Static exports only look at problems in the masters.
- **Image tracing.** "Trace an image…" or pasting a picture in the glyph
  view puts a scan, photo or drawing behind the glyph and shows the traced
  outline on top of it while you adjust the threshold (found
  automatically), the smoothing and the size of specks to ignore. Place
  the image from descender to ascender, or set the drawing on the
  baseline at cap height or x-height, then fine-tune size and position.
  The tracer puts points where a type designer would: on the extremes,
  with sharp corners where two straight edges meet even when the scan is
  blurry, and straight lines for straight stems. Smooth points come out
  with handles in line and nothing almost-but-not-quite straight, so the
  outline checks have nothing to complain about. An empty glyph gets side
  bearings of 5 % of the em. One undo step takes it all back.
- **SVG import.** "Import SVG into the glyph…" or pasting SVG code in the
  glyph view adds the drawing to the glyph, scaled from the SVG's view box
  to the font's ascender and descender, with coordinates on whole units.
  Paths with every command including arcs, rectangles with round corners,
  circles, ellipses, polygons, groups with transforms and shapes reused
  with `<use>` come in; holes follow each shape's fill rule, and an empty
  glyph takes the drawing's width. Strokes and text are left out and
  counted, so you know to convert them to outlines first. One undo step
  takes it all back.
- **Reserved Font Names on export.** When a font under the SIL Open Font
  License still carries one of its reserved names, exporting asks first:
  rename it in Info, export anyway, or cancel.
- **Shortcuts while typing.** Saving, exporting and switching views work
  from inside a text field or the feature editor. The field is committed
  first, so a save never misses what was just typed, and undo, copy, paste,
  select all and moving the cursor stay with the field.
- **Two modes.** On first launch ZFontStudio asks whether you want Beginner
  mode or Type Designer mode, and the switch in the title bar changes it at
  any time. A mode only changes what is shown: the font files are the same.
- **Beginner mode.** A start screen offers five paths to a finished font:
  draw one from scratch, turn your handwriting into a font, trace a drawing
  or a scan, make an icon font, or change an open-licence font. The Steps
  panel lists what to do next with a button for each step, and ticks steps
  off by itself when it can see they are done. The tool rail shows names
  under the icons, and a "What this does" panel explains the current tool in
  plain words.
- **New font.** Ctrl + N (⌘ + N on a Mac) creates a UFO from a family name,
  a style and a character set: English and basic Latin, Western European,
  most European Latin languages, or empty. Glyphs get standard names, the
  combining accents are included, and accented letters are left for "Build
  accented glyphs" once the base letters are drawn. Vertical metrics are set
  so lines are spaced the same on every system. Empty glyphs in the font
  view show a faint placeholder of their character.
- **Handwriting fonts.** "Handwriting template…" saves a PDF with one box for
  each letter, figure and mark in the font, on A4 or US Letter, in three box
  sizes. Fill it in with a dark pen, scan or photograph the pages, and "Read
  scanned handwriting pages…" finds the corner squares, straightens the page,
  reads the page number, traces every box and spaces the letters. Tilted
  photos, uneven light and pages scanned upside down are handled; pages from
  another template are refused with a clear message. Each page is one undo
  step. The template can ask for one or two extra versions of each
  lowercase letter, which the font then rotates through as you type so the
  same letter twice never looks stamped, and for common ligatures such as
  ff, fi and fl.
- **Icon fonts.** "Add icons from a folder of SVGs…" turns every SVG file in
  a folder into a glyph with a private-use code point and a name you can
  type, such as `home`, which the font replaces with the icon. "Export icon
  font with CSS and cheat sheet…" writes a WOFF2 font, a CSS file with a
  class for each icon and an HTML page that shows every icon with its name
  and code.
- **Stroked SVG paths become outlines.** Line-drawn icons and drawings (for
  example from Lucide, Feather or Tabler) import as filled shapes, with the
  stroke width, caps and joins of the file, merged into clean contours with
  points at the extremes.
- **WOFF2 export.** "Export static WOFF2 for the web…" and "Export variable
  WOFF2 for the web…" write compressed web fonts that pass OpenType
  Sanitizer and hold exactly the same tables as the TTF export.
- **Guided tour.** The first time a font is open in each mode, a short tour
  points at the real controls: views, tools, panels, the status bar, the
  mode switch and the command palette. "Show the tour" brings it back.
  Arrow keys step through it and Esc ends it.
- **Path commands.** "Remove overlap" merges overlapping contours into clean
  outlines, "Correct path direction" turns outer shapes and counters the
  right way round, "Reverse contour direction" works on the selected
  contours or the whole glyph, and "Flip horizontally" and "Flip
  vertically" mirror the selection or the glyph. Each is one undo step.
- **Rectangle and ellipse tools** (R and E). Drag to draw a closed
  shape, with Shift for a square or circle and Alt to draw from the centre.
  Corners snap to the metrics and to points, and rectangles can have round
  corners with an exact radius.
- **Knife and measure tools** (K and M). The knife cuts closed contours
  along a line into separate closed shapes and keeps every point it does not
  cut. The measure tool shows the length and angle of a line and the
  distance between every outline it crosses, so stem widths can be read
  straight off.
- **Snapping.** Dragged points, anchors, new pen points and shape corners
  snap to points, the metrics lines, alignment zones, guides, the
  background and mask layers and the glyphs set before and after; a single
  point also lines up with its neighbours. A dotted line shows what it
  snapped to. "Turn snapping on or off" in the command palette switches it.
- **Guides.** "Add guide" and "Add vertical guide" place a guide at the
  selection or the middle of the view, or through two selected points at
  their angle. Drag guides to move them, delete them, and "Make guide
  global" or "Make guide local" moves one between the glyph and the whole
  font. Font guides show in every glyph.
- **Alignment zones** from the font info show as bands on the canvas.
- **Tunni lines.** "Show or hide Tunni lines" draws the Tunni line of each
  curve; drag its handle to change both handles at once. "Balance curves"
  and "Harmonize curves" smooth the selected contours or the whole glyph.
- **Transform panel.** Move, scale, rotate, slant and mirror the selection
  or the whole glyph by exact amounts around any of nine origins. Align the
  selected points or contours to an edge or centre, space them out evenly,
  and unite, subtract, intersect or exclude a selected shape with the rest.
- **Layers panel.** Each glyph lists its own layer, the other layers in the
  UFO and, under their own heading, a background and a mask. Click one to edit it, show or hide the
  others behind the outline, and lock a layer so it cannot be changed by
  accident. "Copy to background", "Swap with background" and "Clear
  background" work in one step, and the background is kept on save.
- **TrueType outlines.** "Convert to quadratic curves" and "Convert to
  cubic curves" change the selected contours or the whole glyph, staying
  within one unit of the original, and the pen can draw quadratic curves
  directly (Settings, Editor). Every tool works on quadratic outlines with
  implied points, the knife and measure tools included.
- **More path commands.** "Add extreme points", "Round coordinates" and
  "Tidy up paths" (doubled points, points on a straight line and curves that
  are really straight), on the selected contours or the whole glyph.
- **Copy, cut, paste and duplicate outlines.** Ctrl + C, X and V move
  contours, components and anchors between glyphs and between fonts, and
  Ctrl + D duplicates the selection next to itself.
- **Preview and display.** W shows the glyph filled without points or
  guides, with a note at the top saying so; picking a tool, clicking the
  canvas or Esc goes back to editing, and preview is never kept after the
  app closes. Points and handles can each be hidden. Before and After fields
  under the canvas set glyphs on either side of the one you edit, kerned,
  so you draw in context.
- **Add, rename, duplicate and delete glyphs.** "Add glyphs…" (Ctrl +
  Shift + G) takes typed or pasted characters, glyph names, or code points
  and ranges such as U+0410-042F, shows what will be added, adds the glyphs
  to every master, and builds accented letters from their parts on request.
  Renaming follows the glyph into components, kerning, groups, the feature
  code and the glyph order in every master. Deleting turns composites that
  used the glyph into outlines first and says so. Each is one undo step.
- **Make component from selection.** The selected contours move into a new
  glyph in every master and stay as a component, so a shape drawn once can
  be reused.
- **List view, scripts and languages.** The font view switches between the
  grid and a list with name, code point, width, category, script and colour
  mark. Script filters appear when a font has more than one script. The
  Languages panel shows how complete the font is for 245 languages, from
  Unicode CLDR data, filters the font view to a language and adds every
  missing letter for it in one click.
- **Saved filters.** Save a search, or build a filter from rules on name,
  category, code point range, width, contours, components, anchors,
  encoding and colour mark, matching all or any of them. Saved filters live
  in the font and appear in the filter list with their counts.
- **Export profiles.** "Export profiles…" (Ctrl + Alt + E) saves sets of
  exports, such as TTF and OTF for the desktop or WOFF2 for the web, with
  or without hinting and with a fixed folder or one asked for each time,
  and runs a whole set with one click. Profiles are stored in the font.
- **Font info sections.** A list of the sections (family, master, vertical
  metrics, axes, masters, instances) sits beside the form, shows where you
  are while scrolling and jumps to a section.
- **Panels.** Panels on the same side fold away smoothly with a click on their
  title and can be dragged into another order (or moved with Alt + Up and Down);
  both are remembered. The workspace button in the title bar switches
  between layouts for drawing, spacing and kerning, and saves your own.
- **Preview strip.** Under the glyph canvas a strip sets the glyph in text at
  a readable size, with the Before and After glyphs or control letters
  around it (HHOAOHH, nnoaonn), and follows every edit at once. Settings,
  Editor turns it off.
- **Sample texts.** The text view lists spacing strings for the selected
  glyph (such as HHAHOHAOO), proofing strings and your own saved texts;
  one click sets the text. The panel is there in every mode, so switching
  between Text, Spacing and Kerning no longer moves the toolbar.
- **Help on the canvas.** The metric lines are labelled with their names
  and values. An empty glyph says what to do with the tool in hand, and in
  Beginner mode the letter shows faintly behind the glyph as a guide to draw
  over (Settings, Editor turns it off). "Open the glyph" in the Steps panel
  opens n, then the next letter not drawn yet.
- **Search opens the best match.** Enter in a glyph search opens the glyph
  for the character typed, then an exact name, then the first name that
  starts with the text.
- **Dialogs keep the keyboard inside** while they are open: Tab cycles
  through their controls, Esc closes them and focus returns to where it
  was.
- **Command palette.** Ctrl + K (or Ctrl + Shift + P) lists every command with
  its shortcut, grouped by area, with the ones you used last at the top.
  Type a few letters to find one, with the matching letters marked, and
  press Enter to run it.
- **Themes.** The dark Ink theme by default, a light theme and a setting that
  follows the system. Ctrl + Alt + T cycles through them. Settings offers
  the same presets as ZFontManager (Ink, Graphite, Darkroom and Blueprint
  dark; Paper, Letterpress, Riso and Process light), your own accent colour,
  an editor for every colour of the theme, the corner radius and the
  interface font.
- **Settings (Ctrl + ,).** A large sheet with the sections down the left.
  General shows the two modes as small sketches of their layout, the themes
  as miniature windows painted in each theme's real colours (System shows
  dark and light split diagonally), and the corner styles as drawn corners.
  Appearance shows every preset the same way. Editor holds every module's
  options, and Keyboard every command's shortcut: press new keys to change
  one, remove it or put it back, with a warning when the keys are already
  taken. The start animation can be turned off under Editor. About shows
  the version and the licence, with links to the website and downloads,
  the source code, the developer and more projects; About ZFontStudio in
  the command palette opens it.
- **Start animation.** When the app starts, a serif Z and s draw themselves
  on a baseline, the s gets its points and handles like a glyph in the
  editor, one point turns into the accent colour, and the name sets in.
  It lasts under three seconds; any key or click skips it, and it never
  plays when the system asks for reduced motion.
- **Start screen.** With no font open, Type Designer mode lists New font,
  Open file, Open UFO folder and Open a font file with a line on what each
  one does and its shortcut, plus the fonts you opened recently (with the
  folder and how long ago, and a button to take one off the list). Beside it
  a large Inter Variable specimen gets heavier where the pointer passes.
- **Beginner start screen.** The five paths are cards with small line
  drawings that act out the path: a curve gets its points, a word writes
  itself, pixels become an outline, icons draw themselves in their tiles, a thin A turns
  bold. Hovering or focusing a card plays it again.
- **First launch.** The question about Beginner or Type Designer mode shows
  both modes as sketches. After the choice the matching start screen builds
  in.
- **App icon.** A serif Z with an outlined s showing its points and handles,
  on the same tile as ZFontManager's icon in a bluer violet. Small sizes
  (the taskbar, file lists, the favicon) use a simplified version that stays
  readable at 16 pixels, and the icon sits in the title bar next to the name.
- **Ten interface languages**, picked from the system language or chosen in
  Settings.
- **Dropdowns, checkboxes and suggestion lists in the app's own style**
  instead of the system's, in every theme. Dropdowns open with the keyboard
  (arrows, Enter, Esc, and typing the first letters jumps to an entry), mark
  the current choice, size themselves to their longest entry and open
  upwards when there is no room below. Kerning group fields suggest the
  groups that already exist.
- **Native window controls** on each system: traffic lights on the left on
  macOS, the usual buttons on the right on Windows and Linux.
- **Portable mode on Windows.** Put a `portable.txt` file next to
  `ZFontStudio.exe` and settings stay in a `data` folder beside it.
