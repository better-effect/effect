import type { Context, Fixer } from '@oxlint/plugins';
import { asNode, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { indentBefore } from '../../kit/text.ts';
import { hoistEdits, isProvidedOp, planHoist, reachesRunner, useWrapperOf } from './hoist.ts';
import type { HoistPlan } from './hoist.ts';
import { effectCombinatorOf } from './combinator.ts';
import type { CombinatorSite } from './combinator.ts';
import { effectRunnerOf } from './runner.ts';
import { receiverText, replaceFix } from './cache-file.ts';
import type { Bindings, CacheFile, MakeMember } from './cache-file.ts';
import { SHAPE_PROBLEM, memoCallOf, memoText } from './memo-call.ts';
import type { MakeProblem } from './memo-call.ts';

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

/** Reports a construction, with the fix to `memo` where one is safe. */
export function migrateMake(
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
    const indent = indentBefore(file.sourceCode, site.hoist.host);
    reportHoist(context, file, node, site.hoist, site.around(memoText(file, call, indent)));
    return;
  }
  context.report({
    node: asNode(node),
    messageId: 'autoMemo',
    fix: replaceFix(
      site.replaced,
      site.around(memoText(file, call, indentBefore(file.sourceCode, node))),
    ),
  });
}
