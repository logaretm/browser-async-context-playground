import * as Sentry from '@sentry/browser';
import type { Span } from '@sentry/browser';
import { SPAN_STATUS_OK } from '@sentry/core';

/**
 * A click-driven async flow, fully instrumented with `startSpan`.
 *
 * Whether the child spans nest correctly depends on whether the active async-context
 * strategy propagates the active span across `await`. The flow includes a CONCURRENT
 * section (`Promise.all` over two branches that each await, then start a child span).
 * Sequential awaits alone do NOT distinguish the strategies: the outer `startSpan`
 * callback never returns while its awaits run, so even the stack strategy keeps the
 * right span on top by accident. Concurrency is where the stack strategy corrupts
 * (branch B's push/pop clobbers branch A's active span) and where a real
 * AsyncContext.Variable holds each branch's context independently.
 *
 * GROUND TRUTH: every step declares the span that SHOULD be its parent, taken from the
 * lexical/dynamic structure of the code (not from getActiveSpan, which is the very thing
 * under test). `nestedCorrectly` compares the parent the SDK actually recorded against
 * that ground-truth parent. This is what catches the stack strategy mis-nesting even
 * though the SDK faithfully records whatever (corrupted) span was active.
 *
 * Requires `parentSpanIsAlwaysRootSpan: false` in Sentry.init — otherwise the browser
 * SDK flattens every span under the root and parent_span_id carries no signal.
 */

export interface SpanNode {
  name: string;
  spanId: string;
  parentSpanId: string | undefined;
  /** id of the span that SHOULD be the parent, per the code structure */
  expectedParentId: string | undefined;
  /** name of that expected parent, for display */
  expectedParentName: string;
  /** true when the SDK's recorded parent matches the ground-truth parent */
  nestedCorrectly: boolean;
}

export interface FlowResult {
  mode: string;
  rootName: string;
  rootId: string;
  nodes: SpanNode[];
  correct: number;
  total: number;
}

function idOf(span: Span): string {
  return Sentry.spanToJSON(span).span_id;
}

/**
 * Start a span whose TRUE parent is `expectedParent`, record how the SDK actually
 * parented it, then run `fn` with the new span so children can declare it as their
 * expected parent.
 */
function tracedStep<T>(
  name: string,
  expectedParent: Span,
  nodes: SpanNode[],
  fn: (self: Span) => Promise<T>,
): Promise<T> {
  const expectedParentId = idOf(expectedParent);
  const expectedParentName = Sentry.spanToJSON(expectedParent).description ?? '(root)';
  return Sentry.startSpan({ name }, async span => {
    const json = Sentry.spanToJSON(span);
    nodes.push({
      name,
      spanId: json.span_id,
      parentSpanId: json.parent_span_id,
      expectedParentId,
      expectedParentName,
      nestedCorrectly: json.parent_span_id === expectedParentId,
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

/**
 * Run the whole flow under a single root span and return the tree the SDK built.
 */
export function runTracedFlow(mode: string, runId: string): Promise<FlowResult> {
  const rootName = `flow.root[${mode}#${runId}]`;
  const nodes: SpanNode[] = [];

  return Sentry.startSpan(
    { name: rootName, attributes: { 'acs.mode': mode, 'acs.run': runId } },
    async (root: Span) => {
      const rootId = idOf(root);

      // --- Sequential section: siblings under root. ---
      await tracedStep('seq.fetch', root, nodes, () => delay(20));
      await tracedStep('seq.parse', root, nodes, () => delay(10));

      // Nested: child started inside another step's async callback. True parent = seq.persist.
      await tracedStep('seq.persist', root, nodes, async persist => {
        await tracedStep('seq.persist.write', persist, nodes, () => delay(10));
      });

      // --- Concurrent section: THE differentiator. ---
      // Both branches are siblings under root; each starts a child whose true parent is
      // that branch. Under stack, the interleaved push/pop mis-nests these; under
      // AsyncContext.Variable each branch keeps its own context.
      await Promise.all([
        tracedStep('par.A', root, nodes, async a => {
          await delay(15);
          await tracedStep('par.A.child', a, nodes, () => delay(5));
        }),
        tracedStep('par.B', root, nodes, async b => {
          await delay(10);
          await tracedStep('par.B.child', b, nodes, () => delay(5));
        }),
      ]);

      // --- Async generator (issue #18 territory): context across yield/resume. ---
      await tracedStep('gen.stream', root, nodes, async () => {
        for await (const _chunk of streamChunks(3)) {
          // each iteration crosses an await boundary
        }
      });

      root.setStatus({ code: SPAN_STATUS_OK });
      const correct = nodes.filter(n => n.nestedCorrectly).length;
      return { mode, rootName, rootId, nodes, correct, total: nodes.length };
    },
  );
}
