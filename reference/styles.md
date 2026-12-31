# Planner styles (styles/*.json)

`plan.py` paints in layers from a large brush to a small one. For each layer it blurs
the photo (sigma = `blur` × radius; keep it low, about 0.25, or every colour is an average and the picture looks soft), renders the strokes so far with FudeScript, and
starts a stroke in every grid cell (`grid` × radius) whose mean difference exceeds
`threshold`, largest differences first, within the layer's share of the 28,500-mark
budget. Each stroke follows the image's edges (perpendicular to the luminance gradient
of the photo blurred by `field_blur` × radius) for `min_len`–`max_len` steps of `step`
× radius, bending by `curvature`, and stops when the canvas there is closer to the photo
than the stroke's colour. `--focus` multiplies the difference inside a region.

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
