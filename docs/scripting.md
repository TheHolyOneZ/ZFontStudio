# Scripting

Scripts are small JavaScript or TypeScript programs that change the open
font. Open the panel with **Show or hide scripts** in the command palette
(Ctrl+K, or ⌘K on a Mac), write a script and press Ctrl+Enter (⌘↵).

A script runs in a separate worker. It sees a copy of the font, the
selection and a few helpers, and nothing else: no files, no network, no
access to the rest of the app. When it finishes, everything it changed is
applied as one step, named after the script, so a single undo takes it all
back. If the script throws an error, nothing changes. A script that runs
longer than 30 seconds is stopped.

TypeScript works as well: type annotations are removed before the script
runs, so they help you read the code but are not checked.

## What a script can use

| Name        | What it is |
| ----------- | ---------- |
| `font`      | The master shown in the app. |
| `masters`   | All masters, in designspace order. |
| `selection` | The selected glyphs of `font`: the glyphs selected in the font view, or the glyph open in the glyph view. |
| `glyph`     | The glyph open in the glyph view, or `null`. |
| `print(...values)` | Writes a line to the output next to the editor. |
| `run(commandId)`   | Runs an app command after the script's changes are applied, for example `run("composites.rebuild")`. |

## Masters

`font` and every entry of `masters` have the same shape.

| Member | Meaning |
| ------ | ------- |
| `name`, `id` | The master's name and its source file. |
| `info` | The font info as plain values, for example `font.info.familyName` or `font.info.unitsPerEm`. Assigning a value changes it; assigning `null` removes the key. |
| `glyphs` | All glyphs in glyph order. |
| `glyph(name)` | One glyph, or `null`. |
| `has(name)` | Whether the glyph exists. |
| `newGlyph(name, { unicode, width })` | Adds a glyph and returns it. |
| `removeGlyph(name)` | Removes a glyph. |
| `kerning.get(first, second)`, `kerning.set(first, second, value)`, `kerning.remove(first, second)`, `kerning.pairs()` | Kerning by glyph or group name. |
| `groups.get(name)`, `groups.set(name, members)`, `groups.remove(name)`, `groups.names()` | Groups, including kerning groups such as `public.kern1.O`. |
| `masters` | All masters again, so a script can move between them. |

## Glyphs

| Member | Meaning |
| ------ | ------- |
| `name` | The glyph name. |
| `unicode`, `unicodes` | The first code point, or all of them. |
| `char` | The character of the first code point. |
| `category` | `uppercase`, `lowercase`, `letter`, `figure`, `mark`, `space`, `punctuation`, `symbol`, `other` or `unencoded`, from Unicode. |
| `isUppercase`, `isLowercase`, `isEmpty` | Shortcuts for the common cases. |
| `width` | The advance width. |
| `leftMargin`, `rightMargin` | Side bearings measured on the outline, components included. Setting the left one moves the drawing and keeps the right side bearing; setting the right one changes the width. |
| `bounds` | `{ xMin, yMin, xMax, yMax }`, or `null` for an empty glyph. |
| `contours`, `components`, `anchors` | The outline data, in the same shape the app stores: contours are lists of points with `x`, `y`, `type` (`line`, `curve`, `qcurve`, `offcurve`, `move`) and `smooth`. Change them in place or assign new lists. |
| `note`, `markColor` | The glyph note and the colour mark (`"r,g,b,a"` with values from 0 to 1). |
| `move(dx, dy)`, `scale(sx, sy, [ox, oy])`, `transform([a, b, c, d, e, f])` | Change contours, components and anchors together. |
| `clear()` | Removes contours and components. |
| `addComponent(base, dx, dy)`, `addAnchor(name, x, y)`, `rect(x, y, width, height)` | Add parts. |

Coordinates are written back as whole numbers when they are within a
millionth of one, so `scale(1 / 3)` followed by `scale(3)` leaves no
rounding noise. Fractions you ask for, like `move(0.5, 0)`, are kept to four
decimals.

## Examples

Add 10 units to the right side bearing of every lowercase glyph:

```js
for (const g of font.glyphs) {
  if (g.isLowercase) g.rightMargin += 10;
}
```

The same in every master:

```js
for (const m of masters) {
  for (const g of m.glyphs) if (g.isLowercase) g.rightMargin += 10;
}
```

Center the selected glyphs between equal side bearings:

```js
for (const g of selection) {
  const side = Math.round((g.leftMargin + g.rightMargin) / 2);
  g.leftMargin = side;
  g.rightMargin = side;
}
```

Build an accented glyph from components, then let the app place every
accent on its anchors:

```js
for (const m of masters) {
  if (m.has("eacute")) continue;
  const g = m.newGlyph("eacute", { unicode: 0xe9, width: m.glyph("e").width });
  g.addComponent("e");
  g.addComponent("acutecomb");
}
run("composites.rebuild");
```

List glyphs that have a code point but nothing drawn:

```js
for (const g of font.glyphs) {
  if (g.unicode !== null && g.isEmpty && g.category !== "space") print(g.name, g.char);
}
```

Kern every pair of capital letters that has no kerning yet a little tighter,
typed:

```ts
const caps: string[] = font.glyphs.filter((g) => g.isUppercase).map((g) => g.name);
for (const a of caps) for (const b of caps) {
  if (font.kerning.get(a, b) === null) font.kerning.set(a, b, -5);
}
```

## Saved scripts

The panel keeps a list of named scripts. **Save** stores the current one
under the name in the field, **New** starts an empty script and **Delete**
removes it. The list lives in the app settings, not in the font, so it is
there for every project.
