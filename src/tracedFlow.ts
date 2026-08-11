import * as Sentry from '@sentry/browser';
import type { Span } from '@sentry/browser';
import { SPAN_STATUS_OK } from '@sentry/core';

/**
 * A click-driven async flow, fully instrumented with `startSpan`.
 *
 * Whether the child spans nest correctly depends on the active async-context strategy
 * AND on `parentSpanIsAlwaysRootSpan`. The flow includes a CONCURRENT section
 * (`Promise.all` over two branches that each await, then start a child span). Sequential
 * awaits alone do NOT distinguish the strategies: the outer `startSpan` callback never
 * returns while its awaits run, so even the stack strategy keeps the right span on top by
 * accident. Concurrency is where the stack strategy corrupts and where a real
 * AsyncContext.Variable holds each branch's context independently.
 *
 * GROUND TRUTH: every step declares the span that SHOULD be its parent, from the code
 * structure. We then classify how the SDK actually parented it:
 *   - correct   : recorded parent == true parent
 *   - flattened : recorded parent == root, but the true parent was deeper (shallow, but
 *                 not lying — this is what `parentSpanIsAlwaysRootSpan: true` produces)
 *   - misnested : recorded parent is some OTHER span (actively wrong — the stack strategy
 *                 clobbering one branch's active span with another's)
 */

export type Nesting = 'correct' | 'flattened' | 'misnested';

export interface SpanNode {
  name: string;
  spanId: string;
  parentSpanId: string | undefined;
  expectedParentId: string | undefined;
  expectedParentName: string;
  nesting: Nesting;
}

export interface FlowResult {
  mode: string;
  label: string;
  rootName: string;
  rootId: string;
  nodes: SpanNode[];
  correct: number;
  flattened: number;
  misnested: number;
  total: number;
}

function idOf(span: Span): string {
  return Sentry.spanToJSON(span).span_id;
}

interface RawStep {
  name: string;
  spanId: string;
  parentSpanId: string | undefined;
  expectedParentId: string | undefined;
  expectedParentName: string;
}

/**
 * Start a span whose TRUE parent is `expectedParent`, record how the SDK actually
 * parented it, then run `fn` with the new span so children can declare it as their parent.
 */
function tracedStep<T>(
  name: string,
  expectedParent: Span,
  raw: RawStep[],
  fn: (self: Span) => Promise<T>,
): Promise<T> {
  const expectedParentId = idOf(expectedParent);
  const expectedParentName = Sentry.spanToJSON(expectedParent).description ?? '(root)';
  return Sentry.startSpan({ name }, async span => {
    const json = Sentry.spanToJSON(span);
    raw.push({
      name,
      spanId: json.span_id,
      parentSpanId: json.parent_span_id,
      expectedParentId,
      expectedParentName,
    });
    const result = await fn(span);
    // Sentry only auto-sets a status on the error path; on success it leaves status
    // unset, which the UI renders as "unknown" (red/orange). Mark ok explicitly.
    span.setStatus({ code: SPAN_STATUS_OK });
    return result;
  });
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function* streamChunks(count: number): AsyncGenerator<number> {
  for (let i = 0; i < count; i++) {
    await delay(8);
    yield i;
  }
}

function classify(step: RawStep, rootId: string): Nesting {
  if (step.parentSpanId === step.expectedParentId) return 'correct';
  if (step.parentSpanId === rootId) return 'flattened';
  return 'misnested';
}

/**
 * Run the whole flow under a single root span and return the tree the SDK built.
 */
export function runTracedFlow(mode: string, label: string, runId: string): Promise<FlowResult> {
  const rootName = `flow.root[${mode}#${runId}]`;
  const raw: RawStep[] = [];

  return Sentry.startSpan(
    { name: rootName, attributes: { 'acs.mode': mode, 'acs.run': runId } },
    async (root: Span) => {
      const rootId = idOf(root);

      // --- Sequential section: siblings under root. ---
      await tracedStep('seq.fetch', root, raw, () => delay(20));
      await tracedStep('seq.parse', root, raw, () => delay(10));

      // Nested: child started inside another step's async callback. True parent = seq.persist.
      await tracedStep('seq.persist', root, raw, async persist => {
        await tracedStep('seq.persist.write', persist, raw, () => delay(10));
      });

      // --- Concurrent section: THE differentiator. ---
      // Both branches are siblings under root; each starts a child whose true parent is
      // that branch. Under stack, the interleaved push/pop mis-nests these; under
      // AsyncContext.Variable each branch keeps its own context.
      await Promise.all([
        tracedStep('par.A', root, raw, async a => {
          await delay(15);
          await tracedStep('par.A.child', a, raw, () => delay(5));
        }),
        tracedStep('par.B', root, raw, async b => {
          await delay(10);
          await tracedStep('par.B.child', b, raw, () => delay(5));
        }),
      ]);

      // --- Async generator (issue #18 territory): context across yield/resume. ---
      await tracedStep('gen.stream', root, raw, async () => {
        for await (const _chunk of streamChunks(3)) {
          // each iteration crosses an await boundary
        }
      });

      root.setStatus({ code: SPAN_STATUS_OK });

      const nodes: SpanNode[] = raw.map(s => ({ ...s, nesting: classify(s, rootId) }));
      const correct = nodes.filter(n => n.nesting === 'correct').length;
      const flattened = nodes.filter(n => n.nesting === 'flattened').length;
      const misnested = nodes.filter(n => n.nesting === 'misnested').length;
      return { mode, label, rootName, rootId, nodes, correct, flattened, misnested, total: nodes.length };
    },
  );
}
