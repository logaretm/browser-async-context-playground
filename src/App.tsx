import { useState } from 'react';
import { installAsyncContextStrategy, installStackStrategy, type InstallResult } from './asyncContextStrategy';
import { runTracedFlow, type FlowResult } from './tracedFlow';

type Mode = 'asynccontext' | 'stack';

let runCounter = 0;

function TreeView({ result }: { result: FlowResult }): JSX.Element {
  const healthy = result.correct === result.total;

  return (
    <div style={{ border: `2px solid ${healthy ? '#2e7d32' : '#c62828'}`, borderRadius: 8, padding: 12, marginTop: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>
        {result.mode} {healthy ? '✅ tree intact' : '❌ broken tree'} ({result.correct}/{result.total} steps nested correctly)
      </div>
      <div style={{ color: '#555', fontSize: 12, marginBottom: 8 }}>
        root: {result.rootName} ({result.rootId.slice(0, 8)})
      </div>
      <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ textAlign: 'left', borderBottom: '1px solid #ddd' }}>
            <th>step</th>
            <th>true parent (by code structure)</th>
            <th>SDK recorded parent</th>
            <th>ok?</th>
          </tr>
        </thead>
        <tbody>
          {result.nodes.map(n => (
            <tr key={n.spanId} style={{ borderBottom: '1px solid #f0f0f0' }}>
              <td style={{ fontFamily: 'monospace' }}>{n.name}</td>
              <td style={{ fontFamily: 'monospace', color: n.nestedCorrectly ? '#2e7d32' : '#c62828' }}>
                {n.expectedParentName}
                {n.expectedParentId ? ` (${n.expectedParentId.slice(0, 8)})` : ''}
              </td>
              <td style={{ fontFamily: 'monospace', color: '#777' }}>{n.parentSpanId?.slice(0, 8) ?? '(root)'}</td>
              <td>{n.nestedCorrectly ? '✅' : '❌'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function App(): JSX.Element {
  const [install, setInstall] = useState<InstallResult | null>(null);
  const [results, setResults] = useState<FlowResult[]>([]);
  const [busy, setBusy] = useState(false);

  function applyMode(mode: Mode): void {
    const res = mode === 'asynccontext' ? installAsyncContextStrategy() : installStackStrategy();
    setInstall(res);
  }

  async function runFlow(): Promise<void> {
    if (!install) return;
    setBusy(true);
    try {
      const result = await runTracedFlow(install.mode, String(++runCounter));
      setResults(prev => [result, ...prev]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 860, margin: '40px auto', fontFamily: 'system-ui, sans-serif', padding: '0 16px' }}>
      <h1>Browser AsyncContext ACS Playground</h1>
      <p style={{ color: '#444' }}>
        Same instrumented flow (sequential steps, a <code>Promise.all</code> concurrent section, and an async
        generator), run under two async-context strategies. Watch whether the span tree survives <code>await</code> and
        concurrency.
      </p>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <button onClick={() => applyMode('asynccontext')} disabled={busy}>
          Use AsyncContext.Variable strategy
        </button>
        <button onClick={() => applyMode('stack')} disabled={busy}>
          Use stack fallback (SDK default)
        </button>
      </div>

      {install && (
        <div style={{ fontSize: 13, marginBottom: 12, color: '#333' }}>
          active strategy: <b>{install.mode}</b>
          {install.mode === 'asynccontext' && (
            <>
              {' '}
              backing: <b>simple-async-context polyfill</b>
            </>
          )}
        </div>
      )}

      <button
        onClick={runFlow}
        disabled={!install || busy}
        style={{ padding: '10px 18px', fontSize: 15, fontWeight: 600 }}
      >
        {busy ? 'Running...' : '▶ Run traced flow'}
      </button>

      {!install && <p style={{ color: '#c62828' }}>Pick a strategy first.</p>}

      <div>
        {results.map((r, i) => (
          <TreeView key={i} result={r} />
        ))}
      </div>

      <hr style={{ margin: '24px 0' }} />
      <details>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>How to read this</summary>
        <p style={{ color: '#444', fontSize: 14 }}>
          Each step records the span that was <em>actually active</em> in the caller frame right before it started (via{' '}
          <code>getActiveSpan()</code>) and compares it to the parent the SDK stored on the created span. They match only
          if the active-span context propagated correctly. The decisive part is the <code>par.*</code> concurrent
          section: two branches run interleaved via <code>Promise.all</code>, each awaiting then starting a child. Under
          the stack fallback the branches clobber each other&apos;s active span, so the children mis-nest; under
          AsyncContext.Variable each branch keeps its own context and the tree stays intact. If a DSN is set, the same
          contrast appears in the Sentry trace view (filter by the <code>acs.mode</code> tag).
        </p>
      </details>
    </div>
  );
}
