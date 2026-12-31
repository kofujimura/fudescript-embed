# Putting <fude-painting> in a site

The element needs three files in a folder the site serves as-is, and one script tag.
Copy `runtime/fude-player.js` once; `compile.cjs --out` writes the other two.

- **Plain HTML / GitHub Pages**: put the files next to the page (or in `fude/`) and use
  relative paths. GitHub Pages serves `.gz` as a file, which the player unpacks itself.
- **Next.js** (app or pages router, static export too): files in `public/fude/`. In a
  page or component:
  ```jsx
  import Script from 'next/script';
  export default function Painting() {
    return (<>
      <fude-painting src="/fude/cafe.fude.json.gz" poster="/fude/cafe.png" hud controls alt="...">
        <img src="/fude/cafe.png" alt="..." />
      </fude-painting>
      <Script src="/fude/fude-player.js" strategy="afterInteractive" />
    </>);
  }
  ```
  With a `basePath` (e.g. GitHub Pages project sites), prefix the paths with it. In
  TypeScript, declare the tag once: `declare global { namespace JSX { interface IntrinsicElements { 'fude-painting': any } } }`
  (React 19: `declare module 'react' { namespace JSX { interface IntrinsicElements { 'fude-painting': any } } }`).
  When the HTML comes from a CMS string (`dangerouslySetInnerHTML`), the element still
  upgrades, as long as the script is loaded on the page.
- **Vite / React / Vue / Svelte**: files in `public/fude/`; add
  `<script src="/fude/fude-player.js" defer></script>` to `index.html`. No import is
  needed. Vue: mark the tag as custom (`compilerOptions.isCustomElement: t => t === 'fude-painting'`).
- **Astro**: files in `public/fude/`, and `<script is:inline src="/fude/fude-player.js" defer></script>`.

Size the figure with CSS on the element (`fude-painting { max-width: 640px }`); the
canvas keeps the picture's aspect ratio. `--fude-pen-size` sets the cursor size
(default 4.6% of the width). Servers that add `Content-Encoding: gzip` to `.gz` files
also work: the player checks the bytes it receives.
