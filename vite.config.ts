import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { asyncContextDownlevel, ASYNC_LOWERING } from './src/asyncContextTransform';

// The AsyncContext polyfill (simple-async-context) propagates context by patching
// `Promise.prototype.then`. Native `await` bypasses `.then`, so context is LOST across
// a native await (proven: `after: undefined`). Lowering `await` to `.then`-based code
// routes it back through the patched `.then`, so context survives (`after: 'A'`).
//
// We lower ONLY the async control-flow features (see ASYNC_LOWERING), not the whole
// language level. That keeps the claim we bring to TC39 honest: the only thing that
// changes is how `await` is scheduled, not a wholesale recompile to ES2016.
//
// This lowering is our stand-in for the engine-level propagation the real TC39
// AsyncContext proposal would provide natively. It is an APPROXIMATION: a browser that
// ships AsyncContext natively would not need it, and it only reaches code we compile
// (first-party + bundled deps), not third-party scripts loaded at runtime.
export default defineConfig({
  plugins: [asyncContextDownlevel(), react()],
  // In `vite dev`, dependencies (@sentry/*, react) are pre-bundled by a SEPARATE esbuild
  // pass that would otherwise keep native `await` inside the SDK. Apply the same async
  // lowering there so the SDK's own awaits route through the patched `.then` in dev
  // exactly as they do in the production build. Without this, app code propagates in dev
  // but SDK internals silently would not.
  optimizeDeps: {
    esbuildOptions: {
      supported: { ...ASYNC_LOWERING },
    },
  },
});
