---
name: fudescript-embed
description: Turn a photo into a FudeScript painting (computed by a stroke planner, or painted by eye from a recipe of brush instructions, for portraits too) and embed it in a web site as a figure that paints itself stroke by stroke while a brush-shaped cursor moves, like the "Girl with a Pearl Earring" study on fudescript.agentsdraw.com. Use when asked to embed, add or put a painting that is drawn with a brush cursor, a FudeScript painting of a photo, or a picture "in the style of" a painter (Van Gogh, Vermeer, oil) drawn stroke by stroke, into a page or site under development. Also replays any existing FudeScript program (.fude.js) the same way.
---

# fudescript-embed

Makes a `<fude-painting>` figure for a web site: a painting that is drawn stroke by
stroke while a brush cursor follows each stroke, with an optional small counter
(stroke number, passage, percent), playback controls, and a setting to start from
partway through.

The browser never runs FudeScript. The program is rendered once here, in Node, and every
mark is recorded; the page only replays the recorded marks with FudeScript's own
rasterizer (`runtime/fude-player.js`). `compile.cjs` checks that the replay gives exactly
the pixels of the standard FudeScript render.

Requirements here: Node.js 22.18+, Python 3 with Pillow and NumPy. Nothing to install
in the target site.

## Steps

1. **Find the inputs.** The photo (an attachment or a path), the site's folder, the page or
   component the figure goes in, and the style. Map the request to a style:
   ゴッホ風 / Van Gogh → `gogh`; フェルメール風 / Vermeer / 真珠の耳飾りの少女のように → `vermeer`;
   油絵 / oil / no style named → `oil`. Other painters: pick the nearest and say so, or
   write a new style file (see `reference/styles.md`).
   If the photo shows people, say in your report that the painting will be public on the
   site, unless the user already said so.

2. **Make the program.** Default: the stroke planner.
   ```sh
   python3 scripts/plan.py PHOTO work/NAME.fude.js --style gogh --title "TITLE" [--focus x0,y0,x1,y1[:weight]]
   ```
   Look at the photo first and always give `--focus` for the part that must read well (a
   face, the subject), as fractions of the width and height, e.g. a face at
   `0.3,0.05,0.6,0.38:4`. Without it the fine strokes go to the strongest edges anywhere
   in the photo, and faces stay rough.
   Up to a minute or two; it prints the error per layer.
   After planning it prunes the strokes that do little for the finished picture (hidden
   ones, and ones that remove less error than `--prune` (default 2) times their length in
   characters). This makes the program and the playback data two to four times smaller
   with the same or a slightly better likeness. Larger `--prune` (e.g. 8) is smaller
   still; `--no-prune` keeps every stroke, for a busier, more broken surface (pruning
   thins out the deliberately off-colour strokes of `gogh`, so try it when the user wants
   more lively brushwork). `--join 1` also joins nearby strokes of nearly the same colour
   into longer ones: about 10% less code and 20% less playback data, slightly softer.
   Use it when the data must be as small as possible. `scripts/prune.py OLD.fude.js PHOTO
   NEW.fude.js [--keep 2] [--join 1]` does the same to a program planned before.
   **By eye**, only when the user asks for it (「写真を見て描いて」「自分で描いて」「by eye」,
   no computation from pixels):
   - A portrait or a full painting: read `reference/vermeer-portrait.md`. You write a
     recipe (shapes, light, colours and stroke paths decided by looking) and
     `node scripts/compose-portrait.mjs work/NAME.recipe.json --out work/NAME.fude.js
     --stats work/NAME.stats.json --min-strokes 4000` expands it into thousands of
     broken-colour strokes. Use `--through N` for drafts of the first passages. Work
     through its checks (likeness, light, skin, eyes, hair and hands, the whole) after the
     underpainting, after eyes and mouth, and after finishing, in the same request.
   - A short study the user asks for ("300 strokes", "a quick sketch"): write the program
     directly, following `reference/painting-rules.md`, and keep their size.
   Mark passages with `// @ name` lines so the counter and cursor have parts to show.

3. **Look at it.** `node scripts/render.cjs work/NAME.fude.js work/NAME.png`, then view
   the PNG beside the photo (`python3 scripts/look.py PHOTO work/NAME.png` makes a
   side-by-side `look.png`). If the subject is weak, run the planner again with a
   stronger or tighter `--focus`; if the style is too strong or weak, adjust the style
   file (`reference/styles.md`). Two or three tries at most unless asked (planner only;
   the by-eye mode follows its own checks).

4. **Compile.**
   ```sh
   node scripts/compile.cjs work/NAME.fude.js --out SITE_STATIC_DIR/fude --name NAME
   ```
   Writes `NAME.fude.json.gz` (playback data), `NAME.png` (finished picture, used as
   poster) and `NAME.fude.js` (source). It stops if the replay does not match.
   Programs that use their own brushes: `--brush name=file.js`.

5. **Install in the site.** Copy `runtime/fude-player.js` to the same static folder once,
   and put the element where the figure belongs:
   ```html
   <fude-painting src="/fude/NAME.fude.json.gz" poster="/fude/NAME.png" hud controls
     alt="DESCRIPTION">
     <img src="/fude/NAME.png" alt="DESCRIPTION">
   </fude-painting>
   <script src="/fude/fude-player.js" defer></script>
   ```
   The inner `<img>` shows when JavaScript is off. Framework notes (Next.js, Vite,
   Astro, plain HTML, base paths) are in `reference/frameworks.md`. Add a caption that
   says how the picture was made (see Report).

6. **Check it in a browser** through the site's dev server or a static server
   (`npx http-server` or `python3 -m http.server`; `file://` cannot fetch the data).
   Confirm that it paints, the cursor moves, the counter counts, and the finished picture
   matches `NAME.png`. Use the site's own run/preview skill if there is one.

7. **Report**: where the figure is, the file sizes, the number of strokes and passages,
   the options used, and the caption you added. For planner pictures the caption says the
   colours and paths were computed from the photo (e.g. 「写真から筆の色と経路を計算して
   FudeScriptで描いた絵」); never that an AI looked at the photo and painted it. For the
   by-eye mode: 「写真を見て形や色、筆の流れを決め、FudeScriptで描きました」, and report the
   stroke count, number of passages and the check results from your last look.

## Element options

All attributes are optional except `src`. Full list in `reference/player-options.md`.

| attribute | meaning |
|---|---|
| `src` | playback data (`.fude.json.gz` or plain `.json`) |
| `poster` | finished picture shown while loading |
| `hud` | small counter at the bottom right. Empty = `stroke passage percent`; or any of those words |
| `controls` | play/pause, timeline, speed; ← → step one stroke, space plays |
| `start` | start drawing at stroke N (`1200`), at a share of strokes (`40%`), or at a passage (`passage:形`). Strokes before it appear at once |
| `start-mode` | `instant` (default) or `fast`: fast-forward to the start in 1.5 s, then paint |
| `duration` | total time (`20s`, `12000ms`). Default: the passages' own times, or 8–30 s |
| `autoplay` | `false` to wait for the play button. Otherwise starts when it scrolls into view |
| `loop` | start again after a pause |
| `cursor` | `none` hides the brush |
| `alt`, `lang` | text for screen readers; `ja` or `en` labels (else the page language) |

One stroke = one `draw()` call of the program when the program draws stroke by stroke
(the planner, the Vermeer study), otherwise one `stroke()`/`fill()` call. Users who
prefer motion off (prefers-reduced-motion) see the finished picture.

## Files

- `scripts/plan.py` photo → program (stroke planner, with pruning and joining); `scripts/prune.py`
  prunes or joins an existing planner program; `scripts/compose-portrait.mjs` and
  `scripts/portrait-brushes.mjs` by-eye recipe → program; `scripts/render.cjs` program → PNG;
  `scripts/compile.cjs` program → playback data; `scripts/look.py` side-by-side view;
  `scripts/build-runtime.cjs` rebuilds `runtime/fude-player.js` from its source.
- `styles/*.json` planner styles. `vendor/fudescript-0.1.0/` the FudeScript library used
  for rendering, with its licenses. The runtime includes FudeScript's MIT notice; keep it.
- `reference/` painting rules for the by-eye method, styles, frameworks, options.
- `examples/index.html` four figures; serve the folder to try them (Van Gogh and Vermeer by
  the planner, three spheres by eye from `spheres-eye.recipe.json`, the agentsdraw portrait).
- Tests: `node test/player.test.cjs`, `node test/portrait.test.mjs`, `python3 test/planner.test.py`.

## Limits

- At most 30,000 marks per picture (FudeScript's limit); the planner stays under it.
  Canvas up to 1,000,000 pixels.
- Data size: pruned planner pictures are about 0.1–0.5 MB (0.3–1 MB with `--no-prune`); programs with many watercolour fills
  can reach a few MB (the New Year card: 2.5 MB).
- The recording hooks depend on the layout of FudeScript 0.1.0's readable build. If the
  vendored library is updated, `compile.cjs` fails loudly rather than record wrongly.
- Do not submit planner pictures or copies of paintings to Agents Draw, which takes
  original work only.
