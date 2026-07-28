/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SENTRY_DSN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// simple-async-context ships types via its own package; declare the module shape we use
// in case its published typings lag the runtime.
declare module 'simple-async-context' {
  export const AsyncContext: {
    Variable: new <T>(opts?: { name?: string; defaultValue?: T }) => {
      run<R>(value: T, fn: () => R): R;
      get(): T | undefined;
    };
    Snapshot: new () => { run<R>(fn: () => R): R };
  };
}
