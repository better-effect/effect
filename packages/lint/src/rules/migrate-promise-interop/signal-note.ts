import { childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { DEFAULT_FUNCTIONS } from '../forward-signal.ts';
import { planInsertion } from '../forward-signal/insertion.ts';
import { importBindings, matchListed } from '../forward-signal/matching.ts';

/** A call inside a lifted callback that is not given the run signal. */
export interface SignalGap {
  readonly call: NodeRecord;
  /** Name of the called function, as `forward-signal` shows it. */
  readonly name: string;
}

/**
 * The calls of a lifted callback that `forward-signal` knows and that do not pass a signal today. A migration keeps
 * the old behaviour (user decision 2026-12-01, T-1598), so these are only reported, never rewritten. Calls whose
 * options cannot be judged (a variable, a spread) or that already pass a signal are not listed.
 */
export function signalGaps(
  callback: unknown,
  program: NodeRecord,
  text: string,
): readonly SignalGap[] {
  if (!isRecord(callback)) return [];
  const imports = importBindings(program['body'] as readonly unknown[]);
  const found: SignalGap[] = [];
  const walk = (node: NodeRecord): void => {
    for (const child of childNodes(node)) {
      if (child['type'] === 'CallExpression' && isRecord(child['callee'])) {
        const target = matchListed(child['callee'], DEFAULT_FUNCTIONS, imports);
        if (target !== undefined && planInsertion(child, target, 'signal', text).kind !== 'valid') {
          found.push({ call: child, name: target.name });
        }
      }
      walk(child);
    }
  };
  walk(callback);
  return found;
}
