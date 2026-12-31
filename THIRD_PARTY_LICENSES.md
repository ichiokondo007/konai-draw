# 同梱しているライブラリとフォントのライセンス

konai-draw は次のライブラリとフォントを同梱しています。それぞれのライセンス全文は、`npm install` 後の各パッケージの `LICENSE` にあります。

## ライブラリ

| 名前 | ライセンス | 著作権者 | 全文 |
|---|---|---|---|
| rough.js | MIT | Copyright (c) 2019 Preet Shihn | `node_modules/roughjs/LICENSE` |
| MCP TypeScript SDK（`@modelcontextprotocol/server`・`@modelcontextprotocol/core` 2.4.0、MCP サーバー `out/mcp.cjs` に同梱） | Apache-2.0（一部 MIT） | Copyright (c) 2024-2025 Model Context Protocol a Series of LF Projects, LLC. | `src/assets/licenses/modelcontextprotocol-typescript-sdk.txt` |
| Zod 4.6.7（MCP サーバー `out/mcp.cjs` に同梱） | MIT | Copyright (c) 2025 Colin McDonnell | `src/assets/licenses/zod.txt` |
| Dagre（`@dagrejs/dagre` 3.1.4・`@dagrejs/graphlib` 4.0.8、自動レイアウト。`out/app.js` と `out/mcp.cjs` に同梱） | MIT | Copyright (c) 2012-2014 Chris Pettitt | `src/assets/licenses/dagre.txt` |
| Mermaid 13.0.0（`@mermaid-js/mermaid-base`・`core`・`shared`・`diagram-flowchart`・`-sequence`・`-er`・`-mindmap`・`-state`・`-class`、Mermaid 図の描画。`out/app.js` と `out/mermaid.cjs`（MCP サーバー用）に同梱） | MIT（中に `@braintree/sanitize-url`・`mermaid-ascii` 由来のコード、MIT） | Copyright (c) 2014 - 2026 Knut Sveidqvist | `src/assets/licenses/mermaid.txt` |

## フォント

どれも SIL Open Font License 1.1（OFL-1.1）です。フォントだけを単体で販売することはできません。改変したフォントを配布する場合は OFL のままにし、元のフォント名を使わないでください。

| フォント | 用途 | 著作権者 | パッケージ | 全文 |
|---|---|---|---|---|
| Excalifont | konai-font（既定）の英数字 | Copyright (c) 2024 by Excalidraw. All rights reserved.（https://plus.excalidraw.com/excalifont 、Ellinor Rapp による Virgil をもとにしたフォント） | Excalidraw が分割した woff2 を `@excalidraw/excalidraw` 0.18.1 から取り出して同梱（`src/assets/fonts/excalifont/`、改変なし） | `src/assets/fonts/excalifont/OFL.txt` |
| Xiaolai | konai-font（既定）の日本語 | Copyright 2020-2024 LXGW (https://github.com/lxgw/kose-font) / Copyright 2014 Nozomi Seto (https://ja.osdn.net/projects/setofont/) | Excalidraw が分割した woff2 を `@excalidraw/excalidraw` 0.18.1 から取り出して同梱（`src/assets/fonts/xiaolai/`、改変なし） | `src/assets/fonts/xiaolai/OFL.txt` |
| Klee One | ペン字 | Copyright 2020 The Klee Project Authors (https://github.com/fontworks-fonts/Klee) | `@fontsource/klee-one` 5.3.1 | `node_modules/@fontsource/klee-one/LICENSE` |
| Yusei Magic | マーカー（ほかのフォントに無い文字もこれで補います） | Copyright 2020 The Yusei Magic Project Authors (https://github.com/tanukifont/YuseiMagic) | `@fontsource/yusei-magic` 5.3.0 | `node_modules/@fontsource/yusei-magic/LICENSE` |
| Yomogi | ペン | Copyright 2020 The Yomogi Project Authors (https://github.com/satsuyako/YomogiFont), all rights reserved. | `@fontsource/yomogi` 5.3.0 | `node_modules/@fontsource/yomogi/LICENSE` |
| Zen Kurenaido | 筆ペン | Copyright 2021 The Zen Kurenaido Project Authors (https://github.com/googlefonts/zen-kurenaido) | `@fontsource/zen-kurenaido` 5.3.1 | `node_modules/@fontsource/zen-kurenaido/LICENSE` |
