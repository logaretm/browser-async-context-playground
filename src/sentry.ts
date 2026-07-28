import * as Sentry from '@sentry/browser';

/**
 * Paste your DSN here (or set VITE_SENTRY_DSN in a .env file).
 * Without a DSN, Sentry still builds the span tree locally so the in-page trace viewer
 * works, but nothing is sent to sentry.io.
 */
const DSN = import.meta.env.VITE_SENTRY_DSN ?? '';

let initialized = false;

export function initSentry(): void {
  if (initialized) return;
  initialized = true;

  Sentry.init({
    dsn: DSN || undefined,
    tracesSampleRate: 1.0,
    // CRITICAL for this playground. @sentry/browser hardcodes this to `true`, which
    // flattens EVERY span to be a direct child of the root transaction regardless of
    // what was active when it started. That makes `parent_span_id` a constant (always
    // root) and hides whether context actually propagated. We turn it off so the SDK
    // builds the real nested tree from getActiveSpan(), which is exactly the signal that
    // differs between the AsyncContext.Variable strategy and the stack fallback.
    parentSpanIsAlwaysRootSpan: false,
  });
}

export { Sentry };
