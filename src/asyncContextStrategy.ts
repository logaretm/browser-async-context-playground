// These three live in @sentry/core (the browser package curates its exports and does
// not re-surface them). @sentry/core is a transitive dep of @sentry/browser; we declare
// it explicitly so the import resolves and versions stay pinned together.
import {
  getDefaultCurrentScope,
  getDefaultIsolationScope,
  setAsyncContextStrategy,
  type Scope,
} from "@sentry/core";
import { AsyncContext } from "simple-async-context";

const AsyncVariable = AsyncContext.Variable;

interface Scopes {
  scope: Scope;
  isolationScope: Scope;
}

let installedMode: "asynccontext" | "stack" | null = null;

/**
 * The result of installing the strategy, surfaced to the UI so we can label traces.
 */
export interface InstallResult {
  mode: "asynccontext" | "stack";
}

/**
 * Install the AsyncContext.Variable-backed async context strategy.
 *
 * Modeled 1:1 on Sentry's Deno/Node AsyncLocalStorage strategy
 * (packages/deno/src/async.ts): every `als.run(store, fn)` becomes
 * `variable.run(store, fn)`, and `als.getStore()` becomes `variable.get()`.
 */
export function installAsyncContextStrategy(): InstallResult {
  const scopeVar = new AsyncVariable<Scopes>({ name: "sentry.scopes" });

  function getScopes(): Scopes {
    const scopes = scopeVar.get();
    if (scopes) {
      return scopes;
    }
    // Same fallback as the ALS strategy: if no store is active, use the defaults.
    return {
      scope: getDefaultCurrentScope(),
      isolationScope: getDefaultIsolationScope(),
    };
  }

  function withScope<T>(callback: (scope: Scope) => T): T {
    const scope = getScopes().scope.clone();
    const isolationScope = getScopes().isolationScope;
    return scopeVar.run({ scope, isolationScope }, () => callback(scope));
  }

  function withSetScope<T>(scope: Scope, callback: (scope: Scope) => T): T {
    const isolationScope = getScopes().isolationScope.clone();
    return scopeVar.run({ scope, isolationScope }, () => callback(scope));
  }

  function withIsolationScope<T>(callback: (isolationScope: Scope) => T): T {
    const scope = getScopes().scope;
    const isolationScope = getScopes().isolationScope.clone();
    return scopeVar.run({ scope, isolationScope }, () => callback(isolationScope));
  }

  function withSetIsolationScope<T>(
    isolationScope: Scope,
    callback: (isolationScope: Scope) => T,
  ): T {
    const scope = getScopes().scope;
    return scopeVar.run({ scope, isolationScope }, () => callback(isolationScope));
  }

  setAsyncContextStrategy({
    withScope,
    withSetScope,
    withIsolationScope,
    withSetIsolationScope,
    getCurrentScope: () => getScopes().scope,
    getIsolationScope: () => getScopes().isolationScope,
  });

  installedMode = "asynccontext";
  return { mode: "asynccontext" };
}

/**
 * Install the stack fallback by clearing any custom strategy.
 *
 * Passing `undefined` makes `getAsyncContextStrategy` fall through to the built-in
 * stack strategy (the browser SDK's default today), which does NOT survive `await`.
 * This is the "before" side of the side-by-side comparison.
 */
export function installStackStrategy(): InstallResult {
  setAsyncContextStrategy(undefined);
  installedMode = "stack";

  return { mode: "stack" };
}

export function getInstalledMode(): "asynccontext" | "stack" | null {
  return installedMode;
}
