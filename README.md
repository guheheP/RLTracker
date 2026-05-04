# RLTracker

Rocket League replay analysis prototype with touch scoring, synchronized playback controls, and a 3D replay viewer.

## Development

```bash
npm install
npm run dev
```

The local Vite server can convert uploaded `.replay` files with rrrocket when `tools/rrrocket/.../rrrocket.exe` exists or `RRROCKET_EXE` points to a local rrrocket executable.

## GitHub Pages

This app can be published as a static GitHub Pages site. The Pages build uses `public/default-replay.rltracker.json` as the bundled default replay because server-side `.replay` conversion is not available on GitHub Pages.

Build with `GITHUB_PAGES=true npm run build`, then publish the generated `dist/` directory to the `gh-pages` branch.
