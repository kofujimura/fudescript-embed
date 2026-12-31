# Planner styles (styles/*.json)

`plan.py` paints in layers from a large brush to a small one. For each layer it blurs
the photo (sigma = `blur` × radius; keep it low, about 0.25, or every colour is an average and the picture looks soft), renders the strokes so far with FudeScript, and
starts a stroke in every grid cell (`grid` × radius) whose mean difference exceeds
`threshold`, largest differences first, within the layer's share of the 28,500-mark
budget. Each stroke follows the image's edges (perpendicular to the luminance gradient
of the photo blurred by `field_blur` × radius) for `min_len`–`max_len` steps of `step`
× radius, bending by `curvature`, and stops when the canvas there is closer to the photo
than the stroke's colour. `--focus` multiplies the difference inside a region.

After the last layer the planner prunes. Going back from the last stroke, it finds the
pixels where each stroke is still on top (its opaque core, 0.6 × width, stands for what
it covers) and compares their error against the photo with the error they would have
if the stroke were gone and what lay under it showed. A stroke goes when it removes
less error (RGB, summed over those pixels) than `--prune` × its length in characters;
hidden strokes always go, and the first layer always stays so that no hole shows the
ground. This follows the pruning of O'Donovan & Ruiz (2024) and the per-stroke cost of
Hertzmann's Paint by Relaxation (2001). Measured on three pictures (a portrait, the NASA
portrait, the Van Gogh spheres), `--prune 2` cut the program by 46–76% and the playback
data by 44–74%, and raised PSNR by 0.5–1.2 dB; `--prune 8` cut a little more at the same
likeness. Pruned pictures are smoother, because off-colour strokes go too: with `gogh`
fewer jittered strokes remain in flat areas.

`--join R` (off by default) then joins, within each layer, a stroke to the next one
whose end is within R brush radii, if their colours differ by at most `--join-color`
(RGB, summed) and their widths by at most 25%, up to `--join-max` points. The joined
stroke keeps the first colour and the mean width. `--join 1` after pruning cut about 10%
more code and 20% more playback data, and lowered PSNR by about 0.5 dB.

| key | meaning |
|---|---|
| `radii` | brush radius per layer, in canvas pixels |
| `rounds` | how many render-and-place rounds per layer (more rounds place strokes better) |
| `share` | share of the mark budget per layer |
| `threshold` | difference (RGB distance) below which a cell is left alone |
| `width` | stroke width as a multiple of the radius |
| `saturation`, `contrast` | colour changes for the whole picture |
| `jitter` | random change per stroke: `hue` (0–1 turn), `light`, `saturation` |
| `shadow_tint`, `light_tint` | `[colour, amount]` mixed into dark / light strokes |
| `swirl` | Van Gogh-like swirls in flat areas: `count` centres, `radius` (share of the long side), `flat` (gradient below which swirls take over, share of the maximum) |
| `ground_shade` | ground colour = photo's mean colour × this |
| `tile` | the strokes of a layer are painted region by region; region size as share of the long side |
| `brush` | FudeScript code defining `S(color, width, touch, [x, y, x, y, ...])`, which must `draw` one stroke |
| `marks_per_stroke`, `single_below` | marks one `S` makes (for the budget); widths below `single_below` make one mark. The planner writes `const SINGLE = single_below` into the program, and the brush must use it |
| `max_color_change` | a stroke stops where the photo differs from its colour by more than this (RGB, summed), so strokes do not run across edges |

Presets: `oil` (smooth filbert, dark ground), `vermeer` (soft filbert, warm lights,
cool shadows, six layers down to 2.5 px), `gogh` (short impasto strokes with a light
ridge and a dark groove, swirls in flat areas, saturated broken colour, blue shadows,
yellow lights). To add a painter, copy the nearest preset and change the brush and the
colour keys; keep `S` with the same arguments.
