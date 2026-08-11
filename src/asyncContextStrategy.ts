// These three live in @sentry/core (the browser package curates its exports and does
// not re-surface them). @sentry/core is a transitive dep of @sentry/browser; we declare
// it explicitly so the import resolves and versions stay pinned together.
import {
  getClient,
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

/**
 * The three scenarios the playground compares:
 *  - stack        : built-in stack strategy, nesting ON. Mis-nests under concurrency.
 *  - stack-flat   : stack strategy + parentSpanIsAlwaysRootSpan (the @sentry/browser
 *                   DEFAULT today). Flattens everything under root: shallow but honest.
 *  - asynccontext : AsyncContext.Variable strategy, nesting ON. Correct and deep.
 */
export type Scenario = "stack" | "stack-flat" | "asynccontext";

export interface ScenarioInfo {
  mode: Scenario;
  label: string;
  /** value of parentSpanIsAlwaysRootSpan applied for this scenario */
  flatten: boolean;
}

const LABELS: Record<Scenario, string> = {
  stack: "Stack strategy (nesting on)",
  "stack-flat": "Stack + flatten to root (Sentry browser default today)",
  asynccontext: "AsyncContext.Variable (proposed)",
};

let installedMode: Scenario | null = null;

/**
 * `parentSpanIsAlwaysRootSpan` is a client option, read fresh on every startSpan via
 * `client.getOptions()`. getOptions() returns the live options object, so mutating it
 * takes effect immediately without re-initializing Sentry. This is how we flip the
 * Sentry browser workaround on and off between scenarios at runtime.
 */
function setFlatten(value: boolean): void {
  const client = getClient();
  if (client) {
    (client.getOptions() as { parentSpanIsAlwaysRootSpan?: boolean }).parentSpanIsAlwaysRootSpan = value;
  }
}

/**
 * Install the AsyncContext.Variable-backed async context strategy.
 *
 * Modeled 1:1 on Sentry's Deno/Node AsyncLocalStorage strategy
 * (packages/deno/src/async.ts): every `als.run(store, fn)` becomes
 * `variable.run(store, fn)`, and `als.getStore()` becomes `variable.get()`.
 */
function installAsyncContextStrategy(): void {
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
}

/**
 * Apply one of the three scenarios: sets the async-context strategy AND the
 * `parentSpanIsAlwaysRootSpan` client option, then returns info for the UI.
 */
export function applyScenario(mode: Scenario): ScenarioInfo {
  switch (mode) {
    case "stack":
      // Built-in stack strategy, nesting on -> mis-nests under concurrency.
      setAsyncContextStrategy(undefined);
      setFlatten(false);
      break;
    case "stack-flat":
      // Stack strategy + the Sentry browser workaround -> flat but honest.
      setAsyncContextStrategy(undefined);
      setFlatten(true);
      break;
    case "asynccontext":
      // AsyncContext.Variable strategy, nesting on -> correct and deep.
      installAsyncContextStrategy();
      setFlatten(false);
      break;
  }
  installedMode = mode;
  return { mode, label: LABELS[mode], flatten: mode === "stack-flat" };
}

export function getInstalledMode(): Scenario | null {
  return installedMode;
}
