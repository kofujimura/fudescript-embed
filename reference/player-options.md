# <fude-painting> attributes

- `src` (required): playback data from `compile.cjs`.
- `poster`: image shown until the data has loaded.
- `alt`: description for screen readers (the canvas gets role="img").
- `hud`: shows a small counter at the bottom right. Empty or `true` = all parts; or a
  list of `stroke` (筆 1,234 / 7,734), `passage` (the current `// @` part), `percent`.
- `controls`: play/pause, current time, timeline, total time, speed (1×, 2×, 4×, 0.5×).
  With controls the element takes keyboard focus: space plays or pauses, ← → step one
  stroke. Clicking the picture plays or pauses.
- `start`: where drawing starts. A stroke number (1-based) `1200`, a share of the
  strokes `40%`, or a passage `passage:顔の光`. Strokes before it are painted at once
  (or fast-forwarded, below). The timeline still covers the whole picture.
- `start-mode`: `instant` (default) or `fast` (fast-forward to the start in 1.5 s).
- `duration`: whole playback time, `25s` or `25000ms`. Without it: the passages' own
  times if every passage has one (`// @ ["name", ms]`), otherwise the natural time
  clamped to 8–30 s.
- `autoplay="false"`: wait for the play button. Otherwise playback starts when at least
  30% of the figure is on screen, and pauses when the tab is hidden.
- `loop`: start again 2.5 s after the end.
- `cursor="none"`: no brush cursor.
- `lang`: `ja` or `en` for the counter and button labels (default: the page's language).

Timing: within a passage, each stroke gets time in proportion to its length. When a
stroke has 70 ms or more, the cursor traces it exactly and the stroke grows along its
path; faster strokes are painted whole and the cursor follows them with some lag.

Passages: `// @ name` or `// @ ["name", ms, "#tone"]` lines in the program (the
agentsdraw portrait uses the second form). The planner writes one per layer.
