# Challenge verification evidence

Verified locally on 2026-12-12 against base commit
`add5aa796aece1be2890d96e0ba9dac8aa5fe5f2`.

## Contract measurements

The independent Python kit measured the worked repeated-row program at 334/500 correct
(`0.6680`, Wilson 95% interval `0.6256–0.7079`) against exact success `0.7025`. The named no-repeat
control measured 270/500 (`0.5400`, Wilson interval `0.4962–0.5832`) against exact success `0.5`.
Both predicted values lie inside the measured intervals. Every trial used a fresh conditioned public
key, fair hidden world, mask, seed, and noise.

## Gates

- Production build: `tsc --noEmit && vite build`, passed.
- Vitest: 11 files, 164 tests, passed.
- Native Python: 4 tests, passed.
- Playwright production build: 43 tests, passed. This includes 14 claim checks, 2 full-state dark-theme
  accessibility checks (desktop and 380 px), 7 Challenge/reading checks, and 5 functional flows in
  each of Chromium, Firefox, WebKit, and the mobile project.
- Accessibility: zero axe A/AA violations at both tested widths; the Challenge complete and error
  states were driven through real Pyodide execution.
- Mutation: all 29 source mutations were killed. Bundle hash `fa45480a78a4fb04` changed under every
  compiling mutation and returned to `fa45480a78a4fb04` after restoration. Mutations 12–29 cover the
  Challenge's key-mode, world construction, noise, oracle, return-type, lifecycle, checker, and
  visible-verdict conditions.

## Assets

The pre-Challenge entry set (HTML plus entry CSS and JavaScript) was 80,231 bytes raw / 27,540 bytes
gzip. The completed entry set is 178,517 bytes raw / 56,165 bytes gzip: an initial increase of
98,286 bytes raw / 28,625 bytes gzip. No Pyodide asset is fetched before the first Run.

The self-hosted deferred Pyodide/runtime set is 13,437,876 bytes raw / 6,325,967 bytes gzip. The
downloadable Python kit is 16,100 bytes. Runtime release pins are shared component `2026.12.10.1`
at commit `b70969fc88ded0ca8c983a9d1874f720072fbbd8` and Pyodide `314.0.8`.

## Deployment state

Implementation commits `a96b3e9`, `d97817c`, and `4709763` are local on `main` and intentionally
unpublished until the batch push. Live Pages verification is therefore still pending; it must name
the deployed commit and confirm the base-path Pyodide assets after the batch deployment completes.
