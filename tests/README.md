# Tests

Browser tests for Flight Timer, run with Playwright and Chromium.

- Run all: `npm i --no-save playwright@1.63.0 && npx playwright install chromium && node tests/run-all.mjs`
- Run some: `node tests/run-all.mjs <part of a test name>`
- Screenshots land in `tests/out/` (ignored by git). In GitHub Actions they are uploaded as the `screenshots` artifact.

Each `tests/<feature>.test.mjs` exports `tests = [{name, fn}]`. `fn` gets `{openApp, shot, shots4, assert, base, browser}`.
`openApp({api, ext, viewport, scheme, storage})` serves `site/` on 127.0.0.1 (this turns on `window.__ft`),
mocks `/api/*` and external hosts, and returns `{page, errors, unmocked, close}`. Every test should end with
`assert.deepEqual(errors, [])` so a page error fails it. `lib.mjs` and `run-all.mjs` are shared by all branches; keep them identical.
