# browser-async-context-playground

A side-by-side test of two async-context strategies for the Sentry browser SDK, built to
verify the [TC39 AsyncContext proposal](https://github.com/tc39/proposal-async-context)
against a real SDK.

The same instrumented flow (sequential steps, a `Promise.all` concurrent section, and an
async generator) runs under two strategies:

- **AsyncContext.Variable** — an app-side `AsyncContextStrategy` backed by the
  [`simple-async-context`](https://www.npmjs.com/package/simple-async-context) polyfill,
  modeled 1:1 on Sentry's Node/Deno `AsyncLocalStorage` strategy.
- **stack fallback** — the browser SDK's built-in default today (`setAsyncContextStrategy(undefined)`),
  which does not survive `await`.

Each step declares the parent it *should* have (from the code structure) and the page
compares that to the parent the SDK actually recorded. Result: the AsyncContext strategy
keeps the whole tree intact (9/9); the stack fallback mis-nests the concurrent branches
(7/9).

## What it shows

The same flow, sent to [teley](https://teley.dev) (`bunx teley-cli --local`) once per
scenario. Watch the concurrent section: `par.A.child` and `par.B.child` should each sit
under their own branch.

**1. Stack strategy, nesting on: mis-nested (7/9).** The two branches overwrite each
other's active span, so `par.B` is recorded under `par.A` and `par.A.child` under
`par.B.child`. The tree looks deep but is wrong.

![Stack strategy waterfall with par.B nested under par.A](docs/screenshots/1-stack.png)

**2. Stack + `parentSpanIsAlwaysRootSpan`, the `@sentry/browser` default today:
flattened (6/9).** Every span is a direct child of the root. Nothing is attributed to the
wrong parent, but the nesting is gone.

![Flattened waterfall with every span under the root](docs/screenshots/2-stack-flat.png)

**3. AsyncContext.Variable: correct (9/9).** Each branch keeps its own context, so the
tree matches the code.

![AsyncContext waterfall with each child under its own branch](docs/screenshots/3-asynccontext.png)

## How the polyfill actually propagates

Pure-JS AsyncContext polyfills propagate by patching `Promise.prototype.then`. A native
`await` resumes through the engine's microtask machinery and never calls the patched
`.then`, so context is lost across it. This playground lowers **only** the async
control-flow features (`async`/`await`, async generators, `for await`) via esbuild's
`supported` flags, which routes every continuation back through the patched `.then`.
Everything else (optional chaining, nullish coalescing, etc.) stays modern. This is a
stand-in for the engine-level propagation a native AsyncContext would provide.

## Gotchas found while building this

1. **Sequential awaits don't distinguish the strategies.** The outer `startSpan` callback
   stays on the stack while its awaits run, so even the broken strategy looks correct.
   Concurrency (`Promise.all` over branches) is the only part that diverges.
2. **`@sentry/browser` hardcodes `parentSpanIsAlwaysRootSpan: true`**, flattening every
   span under the root transaction and hiding propagation. This app sets it to `false`.
3. **Measure against ground truth, not `getActiveSpan()`.** Comparing the recorded parent
   to the active span the SDK read from is circular; it always agrees, even when corrupt.

## Run it

```sh
npm install
cp .env.example .env   # optional: add your Sentry DSN to send traces
npm run dev
```

Open the app, pick a strategy, and click **Run traced flow**. Green tree = context intact,
red = broken. With a DSN set, the same contrast shows up in the Sentry trace view (filter
by the `acs.mode` tag).

`npm run e2e` drives both strategies headlessly (requires Google Chrome) and prints the
9/9 vs 7/9 verdict.
