import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { depKey } from '../../kit/names.ts';
import { descendantsOf, enclosingFunction, identifierName, spanningReplacement } from './edits.ts';
import type { Edit } from './edits.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Name of the lazily built dependency getter that replaces a managed runtime. */
export const GET_DEPS_NAME = 'getDeps';

/** Name of the factory map the generated `wire` call reads. */
export const FACTORIES_NAME = 'factories';

/** `Layer.*` members that merge layers into one. */
export const LAYER_MERGE_MEMBERS: ReadonlySet<string> = new Set([
  'mergeAll',
  'merge',
  'provideMerge',
]);

/** `Layer.*` members that build one service. */
export const LAYER_ENTRY_MEMBERS: ReadonlySet<string> = new Set(['succeed', 'sync', 'effect']);

/** Member of `Layer` called by `node`, or undefined. */
export function layerCallMember(node: unknown, bindings: Bindings): string | undefined {
  if (!isRecord(node) || node['type'] !== 'CallExpression' || !isRecord(node['callee'])) {
    return undefined;
  }
  const callee = node['callee'];
  if (callee['type'] !== 'MemberExpression') return undefined;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'Layer' ? use.member : undefined;
}

/** Factory map entry (`key: factory`) for `Layer.succeed|sync|effect(Service, value)`, or undefined. */
export function entryText(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
): string | undefined {
  const member = layerCallMember(call, bindings);
  const args = call['arguments'] as readonly NodeRecord[];
  const [service, value] = args;
  const name = identifierName(service);
  if (member === undefined || !LAYER_ENTRY_MEMBERS.has(member) || args.length !== 2) {
    return undefined;
  }
  if (name === undefined || value === undefined || value['type'] === 'SpreadElement') {
    return undefined;
  }
  const text = sourceCode.getText(asNode(value));
  const key = depKey(name);
  if (member === 'succeed') return `${key}: () => ${text}`;
  if (member === 'sync') return `${key}: ${text}`;
  return `${key}: async () => runOrThrow(${text})`;
}

/** Spread items of a merge call; nested merges are flattened and entry layers become map entries. */
export function mergeItems(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
): readonly string[] | undefined {
  const items: string[] = [];
  for (const arg of call['arguments'] as readonly NodeRecord[]) {
    if (arg['type'] === 'SpreadElement') return undefined;
    const member = layerCallMember(arg, bindings);
    if (member !== undefined && LAYER_MERGE_MEMBERS.has(member)) {
      const nested = mergeItems(sourceCode, arg, bindings);
      if (nested === undefined) return undefined;
      items.push(...nested);
    } else if (member !== undefined && LAYER_ENTRY_MEMBERS.has(member)) {
      const entry = entryText(sourceCode, arg, bindings);
      if (entry === undefined) return undefined;
      items.push(entry);
    } else {
      items.push(`...${sourceCode.getText(asNode(arg))}`);
    }
  }
  return items;
}

/** True when `call` is an argument of another `Layer.*` merge call (the outermost form reports). */
export function isInsideLayerMerge(call: NodeRecord, bindings: Bindings): boolean {
  const parent = parentOf(call);
  if (parent === undefined || parent['type'] !== 'CallExpression') return false;
  const member = layerCallMember(parent, bindings);
  return member !== undefined && LAYER_MERGE_MEMBERS.has(member);
}

/**
 * Replacement for `const rt = ManagedRuntime.make(layer)` and every `rt.runPromise(x)`: one `lazy(() => wire(...))`
 * getter and `runOrThrow(x, await getDeps())` in async functions. Undefined when the runtime is used in another way.
 */
export function managedRuntimeFix(
  sourceCode: SourceCode,
  make: NodeRecord,
): { readonly range: readonly [number, number]; readonly text: string } | undefined {
  const declarator = parentOf(make);
  const declaration = declarator === undefined ? undefined : parentOf(declarator);
  const name = identifierName(declarator?.['id']);
  if (
    declarator?.['type'] !== 'VariableDeclarator' ||
    declarator['init'] !== make ||
    declaration?.['type'] !== 'VariableDeclaration' ||
    (declaration['declarations'] as readonly unknown[]).length !== 1 ||
    name === undefined
  ) {
    return undefined;
  }
  let program: NodeRecord | undefined = declaration;
  while (program !== undefined && program['type'] !== 'Program') program = parentOf(program);
  if (program === undefined) return undefined;
  const edits: Edit[] = [
    {
      range: rangeOf(declaration),
      text: `${String(declaration['kind'])} ${GET_DEPS_NAME} = lazy(() => wire(${FACTORIES_NAME}));`,
    },
  ];
  const asyncMade = new Set<NodeRecord>();
  for (const node of descendantsOf(program)) {
    if (identifierName(node) !== name || node === declarator['id']) continue;
    const member = parentOf(node);
    const call = member === undefined ? undefined : parentOf(member);
    const args = call?.['arguments'];
    if (
      member?.['type'] !== 'MemberExpression' ||
      member['object'] !== node ||
      identifierName(member['property']) !== 'runPromise' ||
      call?.['type'] !== 'CallExpression' ||
      call['callee'] !== member ||
      !Array.isArray(args) ||
      args.length !== 1 ||
      !isRecord(args[0])
    ) {
      return undefined;
    }
    const fn = enclosingFunction(call);
    if (fn === undefined) return undefined;
    if (fn['async'] !== true && !asyncMade.has(fn)) {
      asyncMade.add(fn);
      const start = rangeOf(fn)[0];
      edits.push({ range: [start, start], text: 'async ' });
    }
    edits.push({
      range: rangeOf(call),
      text: `runOrThrow(${sourceCode.getText(asNode(args[0]))}, await ${GET_DEPS_NAME}())`,
    });
  }
  return spanningReplacement(sourceCode.text, edits);
}
