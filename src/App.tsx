import { useState } from 'react';
import { applyScenario, type Scenario, type ScenarioInfo } from './asyncContextStrategy';
import { runTracedFlow, type FlowResult, type Nesting } from './tracedFlow';

let runCounter = 0;

const NESTING_COLOR: Record<Nesting, string> = {
  correct: '#2e7d32', // green
  flattened: '#e08600', // amber
  misnested: '#c62828', // red
};

const NESTING_LABEL: Record<Nesting, string> = {
  correct: 'correct',
  flattened: 'flattened',
  misnested: 'mis-nested',
};

const SCENARIOS: Scenario[] = ['stack', 'stack-flat', 'asynccontext'];

const SCENARIO_BTN: Record<Scenario, string> = {
  stack: '1 · Stack (nesting on)',
  'stack-flat': '2 · Stack + flatten (Sentry default)',
  asynccontext: '3 · AsyncContext.Variable',
};

function borderColor(r: FlowResult): string {
  if (r.misnested > 0) return NESTING_COLOR.misnested;
  if (r.flattened > 0) return NESTING_COLOR.flattened;
  return NESTING_COLOR.correct;
}

function verdict(r: FlowResult): string {
  if (r.misnested > 0) return '❌ mis-nested (wrong parents)';
  if (r.flattened > 0) return '⚠️ flattened (shallow but honest)';
  return '✅ tree intact';
}

function TreeView({ result }: { result: FlowResult }): JSX.Element {
  return (
    <div style={{ border: `2px solid ${borderColor(result)}`, borderRadius: 8, padding: 12, marginTop: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>
        {result.label} — {verdict(result)}
      </div>
      <div style={{ color: '#555', fontSize: 12, marginBottom: 8 }}>
        {result.correct} correct · {result.flattened} flattened · {result.misnested} mis-nested &nbsp;|&nbsp; root:{' '}
        {result.rootName} ({result.rootId.slice(0, 8)})
      </div>
      <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ textAlign: 'left', borderBottom: '1px solid #ddd' }}>
            <th>step</th>
            <th>true parent (by code structure)</th>
            <th>SDK recorded parent</th>
            <th>result</th>
          </tr>
        </thead>
        <tbody>
          {result.nodes.map(n => (
            <tr key={n.spanId} style={{ borderBottom: '1px solid #f0f0f0' }}>
              <td style={{ fontFamily: 'monospace' }}>{n.name}</td>
              <td style={{ fontFamily: 'monospace', color: '#555' }}>
                {n.expectedParentName}
                {n.expectedParentId ? ` (${n.expectedParentId.slice(0, 8)})` : ''}
              </td>
              <td style={{ fontFamily: 'monospace', color: '#777' }}>{n.parentSpanId?.slice(0, 8) ?? '(root)'}</td>
              <td style={{ fontWeight: 600, color: NESTING_COLOR[n.nesting] }}>{NESTING_LABEL[n.nesting]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function LegendChip({ nesting, text }: { nesting: Nesting; text: string }): JSX.Element {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
      <span style={{ width: 10, height: 10, borderRadius: 2, background: NESTING_COLOR[nesting] }} />
      {text}
    </span>
  );
}

export function App(): JSX.Element {
  const [scenario, setScenario] = useState<ScenarioInfo | null>(null);
  const [results, setResults] = useState<FlowResult[]>([]);
  const [busy, setBusy] = useState(false);

  function pick(mode: Scenario): void {
    setScenario(applyScenario(mode));
  }

  async function runFlow(): Promise<void> {
    if (!scenario) return;
    setBusy(true);
    try {
      const result = await runTracedFlow(scenario.mode, scenario.label, String(++runCounter));
      setResults(prev => [result, ...prev]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ maxWidth: 880, margin: '40px auto', fontFamily: 'system-ui, sans-serif', padding: '0 16px' }}>
      <h1>Browser AsyncContext ACS Playground</h1>
      <p style={{ color: '#444' }}>
        Same instrumented flow (sequential steps, a <code>Promise.all</code> concurrent section, and an async
        generator), run under three scenarios. Watch how the span tree changes.
      </p>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
        {SCENARIOS.map(s => (
          <button
            key={s}
            onClick={() => pick(s)}
            disabled={busy}
            style={{
              padding: '8px 12px',
              fontWeight: scenario?.mode === s ? 700 : 400,
              outline: scenario?.mode === s ? '2px solid #1565c0' : 'none',
            }}
          >
            {SCENARIO_BTN[s]}
          </button>
        ))}
      </div>

      {scenario && (
        <div style={{ fontSize: 13, marginBottom: 12, color: '#333' }}>
          active: <b>{scenario.label}</b> &nbsp;·&nbsp; parentSpanIsAlwaysRootSpan:{' '}
          <b>{String(scenario.flatten)}</b>
          {scenario.mode === 'asynccontext' && (
            <>
              {' '}
              &nbsp;·&nbsp; backing: <b>simple-async-context polyfill</b>
            </>
          )}
        </div>
      )}

      <button
        onClick={runFlow}
        disabled={!scenario || busy}
        style={{ padding: '10px 18px', fontSize: 15, fontWeight: 600 }}
      >
        {busy ? 'Running...' : '▶ Run traced flow'}
      </button>

      {!scenario && <p style={{ color: '#c62828' }}>Pick a scenario first.</p>}

      <div style={{ display: 'flex', gap: 18, marginTop: 12 }}>
        <LegendChip nesting="correct" text="correct — nested under true parent" />
        <LegendChip nesting="flattened" text="flattened — pinned to root (shallow, not wrong)" />
        <LegendChip nesting="misnested" text="mis-nested — wrong parent" />
      </div>

      <div>
        {results.map((r, i) => (
          <TreeView key={i} result={r} />
        ))}
      </div>

      <hr style={{ margin: '24px 0' }} />
      <details>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>How to read this</summary>
        <div style={{ color: '#444', fontSize: 14 }}>
          <p>
            Each step declares the parent it <em>should</em> have from the code structure, and we classify how the SDK
            actually parented it. The decisive part is the <code>par.*</code> concurrent section (two branches
            interleaved via <code>Promise.all</code>, each awaiting then starting a child).
          </p>
          <ol>
            <li>
              <b>Stack (nesting on):</b> the branches clobber each other&apos;s active span across <code>await</code>, so
              children get <span style={{ color: NESTING_COLOR.misnested, fontWeight: 600 }}>mis-nested</span> under the
              wrong branch. Actively misleading traces.
            </li>
            <li>
              <b>Stack + flatten (Sentry browser default today):</b> <code>parentSpanIsAlwaysRootSpan: true</code> pins
              every span to the root, so nothing is wrong, but everything deeper than one level is{' '}
              <span style={{ color: NESTING_COLOR.flattened, fontWeight: 600 }}>flattened</span>. This is the workaround
              Sentry ships precisely because async context does not propagate in the browser.
            </li>
            <li>
              <b>AsyncContext.Variable (proposed):</b> each branch keeps its own context, so the whole tree is{' '}
              <span style={{ color: NESTING_COLOR.correct, fontWeight: 600 }}>correct</span> and deep — the workaround
              could be turned off.
            </li>
          </ol>
          <p>If a DSN is set, the same contrast appears in the Sentry trace view (filter by the <code>acs.mode</code> tag).</p>
        </div>
      </details>
    </div>
  );
}
