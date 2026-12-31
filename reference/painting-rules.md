# Painting by eye (the alternative to the planner)

Use this for a short study written directly by eye, at the size the user asks for (a few
KB to 15 KB, a few hundred strokes): named parts, shapes and brushes that a person can
change. For a portrait or a full painting by eye, use the recipe brushes in
`reference/vermeer-portrait.md`: a few hundred flat fills and lines look like a cartoon.
The rules below hold in both. "One colour per area" (rule 13) means one base colour; each
stroke may vary around it, as the recipe brushes do.

Working method (from FudeScript's photograph experiment, paper/photograph/prompt.txt):
- Study the photo as a whole and enlarged, part by part, and write the shapes, light and
  colours yourself. Do not let a program read the photo's pixels (no sampling, tracing,
  edge detection or error measures). `scripts/look.py` is only for looking.
- Render with `node scripts/render.cjs`, compare with `look.py`, revise. Many rounds.
- Put `// @ name` lines before each part (ground, background, figure, face, details,
  highlights) so the player has passages to name and the counter shows them.
- Draw stroke by stroke (one `draw()` per stroke or per small group) if you want the
  counter to count brush strokes; one big `draw()` counts each stroke()/fill() instead.

Rules from the "fudescriptによる描画" practice (duet3/skill.md, Dec 28 2026), tested
there by PSNR/SSIM on six paintings unless marked belief:
1. Lay the ground first: one fill of the whole canvas in the surface colour, then large
   areas back to front as flat `plain` fills. Where bare paper shows (drawings, ink,
   watercolour), leave it paper. (belief)
2. Use the picture's own colours with no pull toward a fixed dark. Darkest and lightest
   as dark and light as the picture's. If unsure, move a colour at most 15% toward the
   picture's average. (tested)
3. `curve: true` only for round things; angular things need `curve: false`. (tested)
4. Soften edges: draw a shape again slightly larger or shifted at opacity 0.4–0.45. (tested)
5. Add a shape only where you can see where it goes; still draw the small features that
   carry likeness (eyes, lips, lit windows). (tested)
6. In paintings avoid thin dark outlines you cannot place exactly. On paper the lines
   are the picture: draw them at about 0.7 of the opacity you see. (belief)
7. Give each area its marks right after its own fill. Copy visible marks' length, width
   and direction. Dotted paintings: one-point `plain` dots 0.004–0.006 W, opacity 0.85. (belief)
8. Grain without a pattern: one `crayon` fill, pressure 0.4, colour about 12 darker,
   opacity 0.2–0.3, over plain areas that are not flat; never a crossed weave. (tested)
9. Dark edge on marks only where the painting's marks are high-contrast and separate:
   a `plain` line 0.0013 W wide, about 70 darker, opacity 0.45. (tested)
10. Soft washes (mist, watercolour sky) are `watercolor` fills. (belief)
11. Points as flat lists expanded in one helper; short helpers for fill, curved fill,
    stroke, ellipse; repeated objects from a table with one `map`. (tested)
12. Clamp every pressure and opacity to 0–1 and every colour channel to 0–255 in your
    helpers; never divide by something that can be 0. (belief)
13. Budget: under 15,000 marks, 2,000 `paint` strokes and 3 canvas-sized `crayon` fills;
    compute one colour per area, not per mark. (belief)
14. The language is a subset: no `substr` (use `slice`), no empty slots or `null` in arrays
    passed to `draw`, a `{ }` arrow must `return`, `Math.random()` repeats each run. (tested)
(W is the picture's width.)
