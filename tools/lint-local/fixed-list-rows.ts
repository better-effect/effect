import type { ESTree, SourceCode, Variable } from '@oxlint/plugins';
import { builtInName, isImportedConstant } from './fixed-list-bindings.ts';

export interface Value {
  readonly node: ESTree.Node | undefined;
  readonly seen: ReadonlySet<Variable>;
  readonly items?: readonly (readonly Value[])[];
}

export const COLLECTIONS: readonly string[] = Object.freeze(['Map', 'Set']);
export const SAME_LENGTH_METHODS: readonly string[] = Object.freeze([
  'entries',
  'keys',
  'map',
  'toReversed',
  'toSorted',
  'values',
]);

export function unknownValue({ node, seen }: Value, sourceCode: SourceCode): Value {
  return { node: isImportedConstant(node, sourceCode) ? node : undefined, seen };
}

export function entryRow(
  seen: ReadonlySet<Variable>,
  values: readonly Value[],
  keys: readonly Value[] = [{ node: undefined, seen }],
): Value {
  return { node: undefined, seen, items: [keys, values] };
}

export function collectionOf({ node }: Value, sourceCode: SourceCode): string | undefined {
  if (node?.type !== 'NewExpression') return undefined;
  const name = builtInName(node.callee, sourceCode);
  return COLLECTIONS.includes(name) ? name : undefined;
}

export function listViewRows(
  { seen }: Value,
  rows: readonly Value[],
  method: string,
  isSet: boolean,
): readonly Value[] {
  if (method === 'values' || (isSet && method === 'keys')) return rows;
  if (method === 'keys') return [{ node: undefined, seen }];
  return rows.map((row) => entryRow(seen, [row], isSet ? [row] : undefined));
}
