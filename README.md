# fudescript-embed

写真を [FudeScript](https://github.com/kofujimura/fudescript) の絵にして、筆型のカーソルが動きながら一筆ずつ描いていく図として Web サイトに埋め込むための、Claude（Claude Code）用のスキルです。[fudescript.agentsdraw.com](https://fudescript.agentsdraw.com/) の「真珠の耳飾りの少女」の習作と同じ見せ方を、どの写真・どのサイトでも使えるようにします。

A Claude skill that turns a photo into a FudeScript painting and embeds it in a web site as a figure that paints itself stroke by stroke under a brush-shaped cursor.

```
fudescript-embed スキルを使用して筆型のカーソルを動かしながら添付の写真のゴッホ風の絵を描く図を埋め込んで
```

## できること

- **写真から絵のプログラムを作る**: `scripts/plan.py`（計画器）が、太い筆から細い筆へ層ごとに、写真と今の絵の差が大きい所へ曲線のストロークを置きます。画風は `styles/` の `gogh`（ゴッホ風）、`vermeer`（フェルメール風）、`oil`（油絵）。描いた後、絵にほとんど効いていない筆（隠れた筆や写真から離れる筆）を間引くので、コードと再生データは間引かない場合の半分から4分の1になります（`--no-prune` で止められます）。`--join 1` を付けると、近くて色の近い筆を一本につないでさらに軽くします。頼まれたときは、エージェントが写真を見て描く方式も使えます。肖像などは、形・光・色・筆の経路を見て決めた指示（recipe）を `scripts/compose-portrait.mjs` が数千〜1万数千の筆に展開します（`reference/vermeer-portrait.md`）。短い習作は直接書きます（`reference/painting-rules.md`）。
- **再生データを作る**: `scripts/compile.cjs` がプログラムを一度描き、全マークを記録して `.fude.json.gz` にします。記録を再生した絵が FudeScript の通常の描画と画素単位で一致することを毎回確かめます。
- **埋め込む**: `<fude-painting>` 要素（`runtime/fude-player.js`、約 31 KB、依存なし）。ストローク数・区切り名・進行率の小さな表示（`hud`）、再生ボタンとシークバー（`controls`）、途中のストロークから描き始める設定（`start="1200"`、`start="40%"`、`start="passage:形"`）があります。

```html
<fude-painting src="/fude/cafe.fude.json.gz" poster="/fude/cafe.png" hud controls start="30%"
  alt="カフェの写真をゴッホ風に描いた絵">
  <img src="/fude/cafe.png" alt="カフェの写真をゴッホ風に描いた絵">
</fude-painting>
<script src="/fude/fude-player.js" defer></script>
```

使い方の手順は [SKILL.md](SKILL.md)、要素の属性は [reference/player-options.md](reference/player-options.md)、各フレームワークへの入れ方は [reference/frameworks.md](reference/frameworks.md) にあります。

## 試す

```sh
npx http-server examples   # または: cd examples && python3 -m http.server
```

`examples/index.html` に4つの図があります（計画器によるゴッホ風の三つの球とNASAの公式肖像写真のフェルメール風、見て書く方式の三つの球、fudescript.agentsdraw.com の真珠の耳飾りの少女の習作）。`file://` では再生データを読み込めないので、サーバー経由で開いてください。

## スキルとして入れる

```sh
git clone https://github.com/kofujimura/fudescript-embed ~/.claude/skills/fudescript-embed
```

必要なもの: Node.js 22.18 以上、Python 3 と Pillow・NumPy。サイト側には何もインストールしません。

## テスト

```sh
node scripts/compile.cjs examples/scene-gogh.fude.js --out /tmp/t   # 再生と通常の描画の一致を確認
node test/player.test.cjs examples                                    # 再生・巻き戻し・1本送り・途中開始のあとで一致を確認
node test/portrait.test.mjs                                           # 見て書く方式の指示の検証、再現性、筆数の下限
```

## 注記とライセンス

- 計画器の絵は、筆の色と経路を写真から計算したものです。図の説明にもそう書いてください。
- `vendor/fudescript-0.1.0/` は FudeScript 0.1.0（MIT License、© 2026 Ko Fujimura）です。`runtime/fude-player.js` はその描画処理を含み、ライセンス文を同梱しています。
- 例の写真: Eileen Collins の NASA 公式肖像（パブリックドメイン、FudeScript リポジトリの `data/astronaut/` から）。三つの球の画像は FudeScript リポジトリの `data/pictures/import/scene-target.png`。真珠の耳飾りの少女の習作は FudeScript リポジトリの `docs/art/portrait.fude.js`。
- 見て書く方式の筆の展開（`scripts/portrait-brushes.mjs`）は、Codex と作った更新仕様書の参照実装に入力検証を加えたものです。
- 計画器の考え方は A. Hertzmann, "Painterly Rendering with Curved Brush Strokes of Multiple Sizes" (SIGGRAPH 1998) によります。

MIT License.
