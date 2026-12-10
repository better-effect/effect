import { childNodes, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { DEFAULT_FUNCTIONS } from '../forward-signal.ts';
import { planInsertion } from '../forward-signal/insertion.ts';
import { importBindings, matchListed } from '../forward-signal/matching.ts';
import { listOf } from '../../kit/node-guards.ts';

export interface SignalGap {
  readonly call: NodeRecord;

  readonly name: string;
}

export function signalGaps(
  callback: unknown,
  program: NodeRecord,
  text: string,
): readonly SignalGap[] {
  if (!isRecord(callback)) return [];
  const imports = importBindings(listOf(program['body']));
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
