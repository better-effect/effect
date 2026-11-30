import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';

/** Concurrency written when the Effect call had none (Effect runs sequentially by default, D-YE-10). */
export const DEFAULT_CONCURRENCY_TEXT = 'concurrency: 1';

/** Result of reading the options argument of `forEach` / `all`. */
export type OptionsPlan =
  | { readonly kind: 'ok'; readonly text: string; readonly discard: boolean }
  | { readonly kind: 'manual' };

function keyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (!isRecord(key) || property['computed'] === true) return undefined;
  if (key['type'] === 'Identifier' && typeof key['name'] === 'string') return key['name'];
  return key['type'] === 'Literal' && typeof key['value'] === 'string' ? key['value'] : undefined;
}

/**
 * Reads the options argument: adds `concurrency: 1` when missing, drops `discard`, keeps the rest verbatim.
 * `'inherit'`, a `mode` option, spreads, computed keys and non-literal options are manual.
 */
export function planOptions(sourceCode: SourceCode, options: NodeRecord | undefined): OptionsPlan {
  if (options === undefined) {
    return { kind: 'ok', text: `{ ${DEFAULT_CONCURRENCY_TEXT} }`, discard: false };
  }
  if (options['type'] !== 'ObjectExpression') return { kind: 'manual' };
  const parts: string[] = [];
  let hasConcurrency = false;
  let discard = false;
  for (const property of options['properties'] as readonly NodeRecord[]) {
    if (property['type'] !== 'Property') return { kind: 'manual' };
    const name = keyName(property);
    if (name === undefined || name === 'mode') return { kind: 'manual' };
    const value = property['value'];
    if (name === 'discard') {
      if (!isRecord(value) || value['type'] !== 'Literal') return { kind: 'manual' };
      discard = value['value'] === true;
      continue;
    }
    if (name === 'concurrency') {
      hasConcurrency = true;
      if (isRecord(value) && value['type'] === 'Literal' && value['value'] === 'inherit') {
        return { kind: 'manual' };
      }
    }
    parts.push(sourceCode.getText(asNode(property)));
  }
  if (!hasConcurrency) parts.push(DEFAULT_CONCURRENCY_TEXT);
  return { kind: 'ok', text: `{ ${parts.join(', ')} }`, discard };
}
