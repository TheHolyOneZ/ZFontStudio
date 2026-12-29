# Making a variable font

This guide takes a font with one style and turns it into a variable font with
a Weight axis. The same steps work for width, slant or any other axis.
Everything here is in Type Designer mode, which you pick in the title bar.

## Four words you will meet

| Word | What it means |
| --- | --- |
| Master | A complete drawing of the font, for example the Regular. You draw masters by hand. |
| Axis | What changes between the masters, for example Weight from 400 to 700. |
| Instance | A named style on the axis, for example SemiBold at 600. ZFontStudio works it out from the masters. |
| Designspace | The file that ties it together: the axes, the instances and where each master sits. Each master is its own UFO next to it. |

You draw two masters and get every weight in between.

## 1. Finish the first master

Draw the Regular as far as you can before you add the Bold. The Bold starts as
a copy, so everything that is already right, such as the spacing, the kerning
and the accents, comes along. A glyph you add later is added to all masters.

## 2. Add the second master

Press Ctrl + K (⌘ K on a Mac) and choose **Add a master**. The button next to
the search field in the font view and the one in the Info view do the same.

![The Make a variable font dialog. The axis is Weight, Light is at 300 and the new master Bold is at 700.](screenshots/add-master.png)

1. Choose what changes between the masters, here Weight.
2. Say where your font sits and where the new master sits. For weight, 400 is
   Regular and 700 is Bold.
3. Check the name and press **Add master**.

ZFontStudio saves your UFO, writes a designspace file next to it and opens
that. From now on, open the designspace instead of the UFO. The new master is
written to the same folder when you save.

## 3. Draw the Bold

The menu next to the search field switches between the masters. Pick Bold,
open a glyph and move its points until it looks bold.

Move points rather than adding or deleting them. A glyph can only blend when
it has the same contours, with the same number of points in the same order, in
every master. If a glyph needs another point, add it at the same place in every
master.

## 4. Check that it blends

The status bar says whether all glyphs interpolate. When one does not:

- **Show glyphs that do not interpolate** in the command palette lists them.
- The glyph panel on the right names the reason. Start points, contour order
  and contour direction have a button that fixes them. A different number of
  points is yours to correct.

To see the result, open the Text view and choose Compare. It sets your text in
every master and every instance.

## 5. Add the styles in between

Open the Info view and scroll to Instances. **Add instance** makes a new style.
Give it a name and a position, for example SemiBold at 600. Apps show these
names in their font menu.

## 6. Export

- **Export variable font** (Ctrl + Shift + E, ⌘ Shift E on a Mac) writes one
  TTF with the whole axis.
- **Export instances as TTF** or **as OTF** writes one ordinary font per
  instance, for apps that don't support variable fonts.

## More masters and axes

**Add a master** in a designspace asks which master to copy and where the new
one goes. A Thin at 100 stretches the axis down to 100. A master between two
others corrects a weight that does not come out well by blending alone.

**Add an axis** adds a second direction, for example Width. Every master starts
at the default value of the new axis, so nothing changes until you add a master
at another value. With Weight and Width, these four are a good start: Regular,
Bold, Condensed and Bold Condensed.

Removing a master in the Info view takes it out of the designspace. Its UFO
stays in the folder. The master at the default position of every axis can't be
removed, because the others are stored as differences from it.
