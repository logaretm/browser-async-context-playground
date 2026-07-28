import type { Plugin } from 'vite';

/**
 * The "AsyncContext transform" for this playground.
 *
 * WHAT IT DOES: forces esbuild to lower ONLY the async control-flow features
 * (`async`/`await`, async generators, `for await`) to `.then`/generator-based code, while
 * leaving all other modern syntax (optional chaining, nullish coalescing, spread, ...)
 * untouched. This is the surgical alternative to `target: 'es2016'`, which would
 * downlevel everything from that era as collateral.
 *
 * WHY: the pure-JS AsyncContext polyfill propagates context by patching
 * `Promise.prototype.then`. A NATIVE `await` resumes through the engine's microtask
 * machinery, which never calls the patched `.then`, so the polyfilled context is lost
 * across it. Lowering `await` routes the continuation back through `.then`, restoring
 * propagation. Only the async features matter; nothing else needs to change.
 *
 * This is deliberately a thin wrapper over a few esbuild `supported` flags rather than a
 * hand-written AST transform. A hand-rolled transform emitting `AsyncContext.Snapshot`
 * calls is NOT actually simpler or more faithful: `AsyncContext.Variable` has no
 * `.set()`, only `.run(value, fn)`, so "restore after await" is not expressible as an
 * inline statement. CPS/generator lowering is the real mechanism, which is exactly what
 * esbuild's async lowering already does.
 *
 * FIDELITY CAVEAT: a browser shipping AsyncContext natively would need none of this.
 * This only models the proposal's END-STATE SEMANTICS for code we compile.
 */

/**
 * The exact set of esbuild features whose lowering routes continuations through the
 * patched `Promise.prototype.then`. Kept in one place so the plugin and any redundant
 * config safety-net stay in lockstep.
 */
export const ASYNC_LOWERING: Record<string, boolean> = {
  'async-await': false, // async functions + `await`
  'async-generator': false, // `async function*`
  'for-await': false, // `for await (... of ...)` — the streaming step
};

export function asyncContextDownlevel(): Plugin {
  return {
    name: 'async-context-downlevel',
    enforce: 'pre',
    config() {
      return {
        esbuild: { supported: { ...ASYNC_LOWERING } },
      };
    },
  };
}
