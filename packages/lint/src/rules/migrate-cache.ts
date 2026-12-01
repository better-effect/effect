import type { Context, ESTree, Fixer, Node, SourceCode } from '@oxlint/plugins';
import { emittedName, isEmitted } from '../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { enclosingFunction, localNameOf } from '../kit/core-ops.ts';
import { defineYagniRule, readOptions } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../kit/effect-bindings.ts';
import type { RuleHints } from '../kit/cross-file-hints.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { guideUrl } from '../mapping.ts';
import {
  hoistEdits,
  isProvidedOp,
  planHoist,
  programOf,
  reachesRunner,
  useWrapperOf,
} from './migrate-cache/hoist.ts';
import type { HoistPlan } from './migrate-cache/hoist.ts';
import { effectCombinatorOf } from './migrate-cache/combinator.ts';
import type { CombinatorSite } from './migrate-cache/combinator.ts';
import { lookupKeyType } from './migrate-cache/lookup-key.ts';
import { effectRunnerOf } from './migrate-cache/runner.ts';
import { ttlText } from './migrate-cache/ttl.ts';
import { descendantsOf } from './migrate-services/edits.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;
type Options = readonly [{ readonly memoExports: RuleHints['memoExports'] }];
const DEFAULT_OPTIONS: Options = [{ memoExports: [] }];

/** Parameter name of the generated `key` function when the lookup does not name one. */
export const DEFAULT_KEY_PARAM = 'k';

const CALLABLE_RECEIVERS: ReadonlySet<string> = new Set([
  'Identifier',
  'MemberExpression',
  'CallExpression',
]);

function propertyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (property['type'] !== 'Property' || property['computed'] === true || !isRecord(key)) {
    return undefined;
  }
  return typeof key['name'] === 'string' ? key['name'] : undefined;
}

function lineIndent(sourceCode: SourceCode, node: NodeRecord): string {
  const [start] = rangeOf(node);
  const text = sourceCode.text;
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, start))?.[0] ?? '';
}

/** Per-file data the cache helpers read. */
interface CacheFile {
  readonly sourceCode: SourceCode;
  readonly bindings: Bindings;
  /** Names the option `memoExports` lists. */
  readonly hinted: ReadonlySet<string>;
}

function textOf(file: CacheFile, node: NodeRecord): string {
  return file.sourceCode.getText(asNode(node));
}

function replaceFix(
  node: NodeRecord,
  replacement: string,
): (fixer: Fixer) => ReturnType<Fixer['replaceTextRange']> {
  return (fixer: Fixer) =>
    fixer.replaceTextRange([...rangeOf(node)] as [number, number], replacement);
}

/** True for an arrow or function expression. */
function isFunctionExpression(node: NodeRecord): boolean {
  return node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression';
}

/** Lookup text for `memo` (function references are wrapped, their key typed from the referenced function) and its key option, or undefined when no key can be built. */
function lookupParts(
  lookup: NodeRecord,
  file: CacheFile,
): { readonly lookup: string; readonly key: string | undefined } | undefined {
  if (isFunctionExpression(lookup)) {
    const params = lookup['params'] as readonly NodeRecord[];
    const only = params[0];
    if (params.length === 0) return { lookup: textOf(file, lookup), key: undefined };
    if (params.length !== 1 || only?.['type'] !== 'Identifier') return undefined;
    const name = String(only['name']);
    return { lookup: textOf(file, lookup), key: `(${name}) => ${name}` };
  }
  const type = lookupKeyType(lookup, DEFAULT_KEY_PARAM);
  if (type === undefined) return undefined;
  return {
    lookup: `(${DEFAULT_KEY_PARAM}: ${type}) => ${textOf(file, lookup)}(${DEFAULT_KEY_PARAM})`,
    key: `(${DEFAULT_KEY_PARAM}) => ${DEFAULT_KEY_PARAM}`,
  };
}

type MakeMember = 'make' | 'makeWith';

/** Why a construction cannot become `memo`: its shape, or a time to live that cannot be read (reported on `value`). */
type MakeProblem =
  | { readonly kind: 'shape' }
  | { readonly kind: 'ttl'; readonly value: NodeRecord };

const SHAPE_PROBLEM: MakeProblem = { kind: 'shape' };

/** What one option entry contributes: the lookup, an option part, nothing, or a problem. */
type OptionEntry =
  | MakeProblem
  | { readonly kind: 'lookup'; readonly value: NodeRecord }
  | { readonly kind: 'part'; readonly text: string }
  | { readonly kind: 'skip' };

/** The options object of `Cache.make(options)` / `Cache.makeWith(lookup, options)`; undefined for any other shape. */
function makeOptions(args: readonly NodeRecord[], member: MakeMember): NodeRecord | undefined {
  const isMake = member === 'make';
  const options = isMake ? args[0] : args[1];
  if (args.length !== (isMake ? 1 : 2) || options?.['type'] !== 'ObjectExpression') {
    return undefined;
  }
  return args.some((arg) => arg['type'] === 'SpreadElement') ? undefined : options;
}

function optionEntry(property: NodeRecord, member: MakeMember, file: CacheFile): OptionEntry {
  const name = propertyName(property);
  const value = property['value'];
  if (name === undefined || !isRecord(value)) return SHAPE_PROBLEM;
  if (member === 'make' && name === 'lookup') return { kind: 'lookup', value };
  if (name === 'timeToLive') {
    const ttl = ttlText(file.sourceCode, value, file.bindings);
    return ttl === undefined ? { kind: 'ttl', value } : { kind: 'part', text: `ttl: ${ttl}` };
  }
  if (name === 'capacity') return { kind: 'part', text: textOf(file, property) };
  return name === 'requireServicesAt' ? { kind: 'skip' } : SHAPE_PROBLEM;
}

/** The lookup and `memo` option parts of a construction's options, in source order, or the first problem. */
function optionParts(
  options: NodeRecord,
  member: MakeMember,
  lookup: NodeRecord | undefined,
  file: CacheFile,
): { readonly lookup: NodeRecord | undefined; readonly parts: readonly string[] } | MakeProblem {
  let found = lookup;
  const parts: string[] = [];
  for (const property of options['properties'] as readonly NodeRecord[]) {
    const entry = optionEntry(property, member, file);
    if (entry.kind === 'shape' || entry.kind === 'ttl') return entry;
    if (entry.kind === 'lookup') found = entry.value;
    if (entry.kind === 'part') parts.push(entry.text);
  }
  return { lookup: found, parts };
}

/** The pieces of the `memo(...)` call a construction becomes. */
interface MemoCall {
  readonly lookup: string;
  readonly parts: readonly string[];
  readonly multiline: boolean;
}

function memoCallOf(node: NodeRecord, member: MakeMember, file: CacheFile): MemoCall | MakeProblem {
  const args = node['arguments'] as readonly NodeRecord[];
  const options = makeOptions(args, member);
  if (options === undefined) return SHAPE_PROBLEM;
  const read = optionParts(options, member, member === 'make' ? undefined : args[0], file);
  if ('kind' in read) return read;
  const converted = read.lookup === undefined ? undefined : lookupParts(read.lookup, file);
  if (converted === undefined) return SHAPE_PROBLEM;
  const parts = converted.key === undefined ? read.parts : [`key: ${converted.key}`, ...read.parts];
  return { lookup: converted.lookup, parts, multiline: textOf(file, options).includes('\n') };
}

/** Text of the `memo(...)` call, with one option per line at `indent` when the old options spanned lines. */
function memoText(file: CacheFile, call: MemoCall, indent: string): string {
  const body = call.multiline
    ? `{\n${call.parts.map((part) => `${indent}  ${part},\n`).join('')}${indent}}`
    : `{ ${call.parts.join(', ')} }`;
  return `${emittedName(file.sourceCode, 'memo')}(${call.lookup}, ${body})`;
}

/** The `yield*` around a construction, which the memo replaces too. */
function delegatedYield(node: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(node);
  return parent?.['type'] === 'YieldExpression' && parent['delegate'] === true ? parent : undefined;
}

const PATTERNS: ReadonlySet<string> = new Set(['ObjectPattern', 'ArrayPattern']);

/** True when `value` is destructured: the init of `const { a } = value` or the right side of `({ a } = value)`. */
function isDestructured(value: NodeRecord): boolean {
  const parent = parentOf(value);
  const target =
    parent?.['init'] === value
      ? parent['id']
      : parent?.['right'] === value
        ? parent['left']
        : undefined;
  return isRecord(target) && PATTERNS.has(String(target['type']));
}

/** Where the memo goes: the node it replaces, the text around it, and the move out of an op body when one applies. */
interface MemoSite {
  readonly replaced: NodeRecord;
  readonly around: (memo: string) => string;
  readonly hoist: HoistPlan | undefined;
}

const AS_IS = (memo: string): string => memo;

/** The hoist of `const name = await use(<expression>)` in an op body; undefined without a wrapper or when it cannot move. */
function hoistOf(expression: NodeRecord, wrapper: NodeRecord | undefined): HoistPlan | undefined {
  return wrapper === undefined ? undefined : planHoist(expression, wrapper);
}

/**
 * The site of a construction no combinator receives: the Effect runner that only yields the cache (T-1394), else the
 * `await use(...)` wrapper, else the `yield*`, else the construction. Undefined when the memo would be destructured or
 * handed to something that runs ops or reads an `Exit`, a promise or a fiber (T-1376, T-1381, T-1386, T-1394): a memo
 * is one function.
 */
function plainSite(node: NodeRecord, bindings: Bindings): MemoSite | undefined {
  const runner = effectRunnerOf(node, bindings);
  if (runner?.kind === 'fallback' || reachesRunner(node)) return undefined;
  const wrapper = useWrapperOf(node);
  const replaced = runner?.replaced ?? wrapper ?? delegatedYield(node) ?? node;
  if (isDestructured(replaced)) return undefined;
  return { replaced, around: AS_IS, hoist: hoistOf(node, wrapper) };
}

/**
 * `Effect.map(C, f)` read once (T-1399): the runner that only yields its value, the `await use(...)` or the `yield*`
 * becomes `f(memo)`, since making the cache cannot fail. Undefined for any other reader.
 */
function mappedSite(
  call: NodeRecord,
  around: MemoSite['around'],
  bindings: Bindings,
): MemoSite | undefined {
  const runner = effectRunnerOf(call, bindings);
  if (runner !== undefined) {
    return runner.kind === 'drop'
      ? { replaced: runner.replaced, around, hoist: undefined }
      : undefined;
  }
  const wrapper = useWrapperOf(call);
  const replaced = wrapper ?? delegatedYield(call);
  return replaced === undefined ? undefined : { replaced, around, hoist: hoistOf(call, wrapper) };
}

/** True when `call` is run right where it is written: by `yield*`, `use`, an Effect runner, core `run` or `provide`. */
function runsInPlace(call: NodeRecord, bindings: Bindings): boolean {
  return (
    delegatedYield(call) !== undefined ||
    useWrapperOf(call) !== undefined ||
    reachesRunner(call) ||
    isProvidedOp(call) ||
    effectRunnerOf(call, bindings) !== undefined
  );
}

/**
 * The site of a construction an Effect combinator receives (T-1399): `Effect.map` is read through its reader,
 * `Effect.flatMap(C, f)` run in place becomes the effect `f(memo)`. Undefined (a fallback) for any other shape: a
 * flatMap kept for later would share one cache across its runs.
 */
function combinatorSite(
  site: Exclude<CombinatorSite, { readonly kind: 'fallback' }>,
  file: CacheFile,
): MemoSite | undefined {
  const fn = receiverText(file, site.fn);
  const around = (memo: string): string => `${fn}(${memo})`;
  if (site.kind === 'map') return mappedSite(site.call, around, file.bindings);
  return runsInPlace(site.call, file.bindings)
    ? { replaced: site.call, around, hoist: undefined }
    : undefined;
}

/** Where the memo of a construction goes; undefined when the construction must stay for the user. */
function memoSiteOf(node: NodeRecord, file: CacheFile): MemoSite | undefined {
  const combinator =
    effectRunnerOf(node, file.bindings) === undefined
      ? effectCombinatorOf(node, file.bindings)
      : undefined;
  if (combinator === undefined) return plainSite(node, file.bindings);
  return combinator.kind === 'fallback' ? undefined : combinatorSite(combinator, file);
}

/** Reports a construction that cannot become `memo`: an unreadable time to live on its value, else the construction. */
function reportMakeProblem(context: Context, node: NodeRecord, problem: MakeProblem): void {
  if (problem.kind === 'ttl') {
    context.report({ node: asNode(problem.value), messageId: 'fallbackTtl' });
    return;
  }
  context.report({ node: asNode(node), messageId: 'fallbackCacheShape' });
}

/** Reports a construction awaited in an op body, moved to module level by the fix. */
function reportHoist(
  context: Context,
  file: CacheFile,
  node: NodeRecord,
  plan: HoistPlan,
  value: string,
): void {
  const declaration = `const ${plan.name} = ${value};`;
  context.report({
    node: asNode(node),
    messageId: 'autoMemoHoist',
    fix: (fixer: Fixer) =>
      hoistEdits(file.sourceCode, plan, declaration).map((edit) =>
        fixer.replaceTextRange([...edit.range] as [number, number], edit.text),
      ),
  });
}

function migrateMake(
  context: Context,
  file: CacheFile,
  node: NodeRecord,
  member: MakeMember,
): void {
  const call = memoCallOf(node, member, file);
  if ('kind' in call) {
    reportMakeProblem(context, node, call);
    return;
  }
  const site = memoSiteOf(node, file);
  if (site === undefined) {
    reportMakeProblem(context, node, SHAPE_PROBLEM);
    return;
  }
  if (site.hoist !== undefined) {
    const indent = lineIndent(file.sourceCode, site.hoist.host);
    reportHoist(context, file, node, site.hoist, site.around(memoText(file, call, indent)));
    return;
  }
  context.report({
    node: asNode(node),
    messageId: 'autoMemo',
    fix: replaceFix(
      site.replaced,
      site.around(memoText(file, call, lineIndent(file.sourceCode, node))),
    ),
  });
}

/** Receiver text of a call or member access on the cache expression. */
function receiverText(file: CacheFile, cache: NodeRecord): string {
  return CALLABLE_RECEIVERS.has(String(cache['type']))
    ? textOf(file, cache)
    : `(${textOf(file, cache)})`;
}

/** The initialiser of `const <name> = <init>` when `node` is that declarator; undefined otherwise. */
function initOf(node: NodeRecord, name: string): NodeRecord | undefined {
  const id = node['id'];
  const init = node['init'];
  if (node['type'] !== 'VariableDeclarator' || !isRecord(id) || id['name'] !== name) {
    return undefined;
  }
  return isRecord(init) ? init : undefined;
}

function isCacheMake(use: EffectMember | undefined): boolean {
  return use?.module === 'Cache' && (use.member === 'make' || use.member === 'makeWith');
}

/** How `call` builds a cache: `memo` once migrated, else `Cache.make` / `Cache.makeWith`; undefined for any other call. */
function constructionKind(call: NodeRecord, bindings: Bindings): 'memo' | MakeMember | undefined {
  const callee = call['callee'];
  if (call['type'] !== 'CallExpression' || !isRecord(callee)) return undefined;
  // An already migrated `memo(() => ...)` counts too: a later pass must see the same arity.
  if (callee['type'] === 'Identifier' && isEmitted(callee['name'], 'memo')) return 'memo';
  const use = resolveEffectMember(asNode(callee), bindings);
  if (use?.module !== 'Cache') return undefined;
  return use.member === 'make' || use.member === 'makeWith' ? use.member : undefined;
}

/** The lookup of a construction: the `lookup` option of `Cache.make`, else the first argument. */
function constructionLookup(call: NodeRecord, kind: 'memo' | MakeMember): unknown {
  const [first] = call['arguments'] as readonly NodeRecord[];
  if (kind !== 'make') return first;
  if (first?.['type'] !== 'ObjectExpression') return undefined;
  return (first['properties'] as readonly NodeRecord[]).find(
    (property) => propertyName(property) === 'lookup',
  )?.['value'];
}

/** True for a construction over a lookup function with no parameters. */
function isKeylessConstruction(call: NodeRecord, bindings: Bindings): boolean {
  const kind = constructionKind(call, bindings);
  if (kind === undefined) return false;
  const lookup = constructionLookup(call, kind);
  return (
    isRecord(lookup) &&
    isFunctionExpression(lookup) &&
    (lookup['params'] as readonly NodeRecord[]).length === 0
  );
}

/** True when `name` is built in this file by `Cache.make|makeWith` over a lookup function with no parameters (T-1335). */
function hasKeylessLookup(from: NodeRecord, name: string, bindings: Bindings): boolean {
  const root = programOf(from);
  if (root === undefined) return false;
  return descendantsOf(root).some((declarator) => {
    const init = initOf(declarator, name);
    return (
      init !== undefined &&
      [init, ...descendantsOf(init)].some((call) => isKeylessConstruction(call, bindings))
    );
  });
}

/** A key that cannot have a side effect, so a key-less memo may drop it. */
function isInertKey(key: NodeRecord): boolean {
  switch (key['type']) {
    case 'Literal':
    case 'Identifier':
      return true;
    case 'TemplateLiteral':
      return (key['expressions'] as readonly NodeRecord[]).length === 0;
    case 'MemberExpression':
      return key['computed'] !== true && isRecord(key['object']) && isInertKey(key['object']);
    default:
      return false;
  }
}

/** Replacement of `Cache.get(cache, key)` / `Cache.invalidate(cache, key)`; undefined for other members. */
function keyedReplacement(
  file: CacheFile,
  node: NodeRecord,
  member: string,
  cache: NodeRecord,
  key: NodeRecord,
): string | undefined {
  if (member !== 'get' && member !== 'invalidate') return undefined;
  const receiver = receiverText(file, cache);
  // A key-less lookup makes a memo of no arguments: its key is `undefined` (T-1335).
  const keyless =
    cache['type'] === 'Identifier' && hasKeylessLookup(node, String(cache['name']), file.bindings);
  if (keyless && !isInertKey(key)) return undefined;
  const keyText = keyless ? '' : textOf(file, key);
  return member === 'get' ? `${receiver}(${keyText})` : `${receiver}.invalidate(${keyText})`;
}

/** Replacement of a `Cache.<member>(cache, ...)` call; undefined when it has no memo form. */
function memberReplacement(file: CacheFile, node: NodeRecord, member: string): string | undefined {
  const args = node['arguments'] as readonly NodeRecord[];
  const [cache, key] = args;
  if (cache === undefined || args.some((arg) => arg['type'] === 'SpreadElement')) return undefined;
  if (args.length === 1) {
    return member === 'invalidateAll' ? `${receiverText(file, cache)}.clear()` : undefined;
  }
  return args.length === 2 && key !== undefined
    ? keyedReplacement(file, node, member, cache, key)
    : undefined;
}

function migrateCall(context: Context, file: CacheFile, node: NodeRecord, member: string): void {
  const replacement = memberReplacement(file, node, member);
  if (replacement === undefined) {
    context.report({ node: asNode(node), messageId: 'fallbackCacheMember' });
    return;
  }
  context.report({
    node: asNode(node),
    messageId: member === 'get' ? 'autoCacheGet' : 'autoCacheMember',
    fix: replaceFix(node, replacement),
  });
}

function checkCall(context: Context, file: CacheFile, node: Node): void {
  const record = asRecord(node);
  const callee = record['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
  const use = resolveEffectMember(asNode(callee), file.bindings);
  if (use?.module !== 'Cache') return;
  if (use.member === 'make' || use.member === 'makeWith')
    migrateMake(context, file, record, use.member);
  else migrateCall(context, file, record, use.member);
}

/** True when `name` is declared in the file as `const name = Cache.make|makeWith(...)`. */
function isCacheConstruction(from: NodeRecord, name: string, bindings: Bindings): boolean {
  const root = programOf(from);
  if (root === undefined) return false;
  return descendantsOf(root).some((node) => {
    const init = initOf(node, name);
    const callee = init?.['callee'];
    if (init?.['type'] !== 'CallExpression' || !isRecord(callee)) return false;
    return (
      callee['type'] === 'MemberExpression' &&
      isCacheMake(resolveEffectMember(asNode(callee), bindings))
    );
  });
}

/** True when `node` is an identifier the option lists or a construction declared in this file. */
function isMemoRead(node: unknown, from: NodeRecord, file: CacheFile): node is NodeRecord {
  return (
    isRecord(node) &&
    node['type'] === 'Identifier' &&
    (file.hinted.has(String(node['name'])) ||
      isCacheConstruction(from, String(node['name']), file.bindings))
  );
}

/** `yield* construction` reads the memoised function itself: the memo is not an op. */
function checkYield(context: Context, file: CacheFile, node: Node): void {
  const record = asRecord(node);
  const argument = record['argument'];
  if (record['delegate'] !== true || !isMemoRead(argument, record, file)) return;
  context.report({
    node,
    messageId: 'autoMemo',
    fix: replaceFix(record, textOf(file, argument)),
  });
}

/** The identifier `x` of `use(x)` (`use` under the local name the body binds it to); undefined for any other expression. */
function usedIdentifier(call: unknown): NodeRecord | undefined {
  if (!isRecord(call) || call['type'] !== 'CallExpression') return undefined;
  const callee = call['callee'];
  const args = call['arguments'] as readonly NodeRecord[];
  const [only] = args;
  const useName = localNameOf(enclosingFunction(call), 'use');
  if (!isRecord(callee) || callee['type'] !== 'Identifier' || callee['name'] !== useName) {
    return undefined;
  }
  return args.length === 1 && only?.['type'] === 'Identifier' ? only : undefined;
}

/** `await use(listed)` (a read migrate-gen already rewrote) is the memoised function itself too. */
function checkAwait(context: Context, file: CacheFile, node: Node): void {
  const record = asRecord(node);
  const only = usedIdentifier(record['argument']);
  if (only === undefined || !file.hinted.has(String(only['name']))) return;
  context.report({ node, messageId: 'autoMemo', fix: replaceFix(record, textOf(file, only)) });
}

/** Rewrites Effect `Cache.make`, `Cache.makeWith`, `Cache.get` and the maintenance members into `memo` forms. */
export const migrateCacheRule: YagniRule = defineYagniRule({
  name: 'migrate-cache',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { memoExports: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Replace Effect Cache with a memoised factory built by memo.',
      url: guideUrl('cache-memo'),
    },
    messages: messagesOf('migrate-cache'),
  },
  defaultOptions: DEFAULT_OPTIONS,
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let hinted: ReadonlySet<string> = new Set();
    const file = (): CacheFile => ({ sourceCode: context.sourceCode, bindings, hinted });
    return {
      before(): void {
        const [options] = readOptions<Options>(context, DEFAULT_OPTIONS);
        hinted = new Set(options.memoExports);
      },
      YieldExpression(node: Node): void {
        checkYield(context, file(), node);
      },
      AwaitExpression(node: Node): void {
        checkAwait(context, file(), node);
      },
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression(node: Node): void {
        checkCall(context, file(), node);
      },
    };
  },
});
