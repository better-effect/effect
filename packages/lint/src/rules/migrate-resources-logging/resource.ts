import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { opBlock, queryOf } from '../migrate-combinators/suggest.ts';
import { identifierNames, renameReferences } from './rename.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Outcome of analysing a release callback. */
export type ReleaseResult =
  | { readonly kind: 'exit' }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'unsupported' };

const UNSUPPORTED: ReleaseResult = { kind: 'unsupported' };

function isPlainFunction(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    (node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression') &&
    node['async'] !== true &&
    node['generator'] !== true
  );
}

function rootName(node: unknown): string | undefined {
  let current: unknown = node;
  while (isRecord(current)) {
    if (current['type'] === 'Identifier') return String(current['name']);
    if (current['type'] === 'CallExpression') current = current['callee'];
    else if (current['type'] === 'MemberExpression') current = current['object'];
    else return undefined;
  }
  return undefined;
}

/** Type-query of an operand (`typeof f`, `ReturnType<typeof f>`); undefined for anything that is itself an Effect expression. */
function operandQuery(node: NodeRecord, bindings: Bindings): string | undefined {
  const root = rootName(node);
  return root === undefined || bindings.has(root) ? undefined : queryOf(node);
}

/** Name for the release parameter: the binding's first letter, then fallbacks; never the binding itself or a name the body uses. */
function releaseParamName(binding: string, taken: ReadonlySet<string>): string {
  const candidates = [binding.charAt(0), 'x', 'value', 'resource'];
  return (
    candidates.find(
      (candidate) => candidate !== '' && candidate !== binding && !taken.has(candidate),
    ) ?? `${binding}Value`
  );
}

function isEffectSync(node: NodeRecord, bindings: Bindings): boolean {
  const callee = node['callee'];
  if (node['type'] !== 'CallExpression' || !isRecord(callee)) return false;
  const use = resolveEffectMember(asNode(callee), bindings);
  return use?.module === 'Effect' && use.member === 'sync';
}

/**
 * Release callback of `acquireUseRelease` / `acquireRelease` as a resource release: the `Effect.sync` wrapper is
 * removed and the parameter renamed so it does not shadow the `await using` binding. A second parameter (the exit)
 * is reported as `exit`; any other shape is unsupported.
 */
export function analyzeRelease(
  sourceCode: SourceCode,
  bindings: Bindings,
  release: NodeRecord | undefined,
  binding: string,
): ReleaseResult {
  if (!isPlainFunction(release)) return UNSUPPORTED;
  const params = release['params'] as readonly NodeRecord[];
  if (params.length > 1) return { kind: 'exit' };
  const body = release['body'];
  if (!isRecord(body) || !isEffectSync(body, bindings)) return UNSUPPORTED;
  const args = body['arguments'] as readonly NodeRecord[];
  const thunk = args[0];
  if (args.length !== 1 || !isPlainFunction(thunk) || (thunk['params'] as unknown[]).length > 0) {
    return UNSUPPORTED;
  }
  const inner = thunk['body'] as NodeRecord;
  const param = params[0];
  if (param === undefined) {
    const text = sourceCode.getText(asNode(inner));
    return {
      kind: 'text',
      text: `() => ${inner['type'] === 'BlockStatement' ? text : `{ ${text}; }`}`,
    };
  }
  if (param['type'] !== 'Identifier') return UNSUPPORTED;
  const from = String(param['name']);
  const taken = new Set(identifierNames(inner));
  taken.delete(from);
  const to = releaseParamName(binding, taken);
  const renamed = renameReferences(sourceCode, inner, from, to);
  if (renamed === undefined) return UNSUPPORTED;
  return {
    kind: 'text',
    text: `(${to}) => ${inner['type'] === 'BlockStatement' ? renamed : `{ ${renamed}; }`}`,
  };
}

/** `resource(<acquire>, <release>)` for a `acquireRelease(acquire, release)` bound to `binding`. */
export function resourceCall(
  sourceCode: SourceCode,
  bindings: Bindings,
  args: readonly NodeRecord[],
  binding: string,
): ReleaseResult {
  const [acquire, release] = args;
  if (args.length !== 2 || acquire === undefined || acquire['type'] === 'SpreadElement') {
    return UNSUPPORTED;
  }
  const analysed = analyzeRelease(sourceCode, bindings, release, binding);
  return analysed.kind === 'text'
    ? { kind: 'text', text: `resource(${sourceCode.getText(asNode(acquire))}, ${analysed.text})` }
    : analysed;
}

/** The op text replacing `acquireUseRelease(acquire, use, release)`, or `exit` / `unsupported`. */
export function acquireUseReleaseOp(
  sourceCode: SourceCode,
  bindings: Bindings,
  args: readonly NodeRecord[],
): ReleaseResult {
  const [acquire, use, release] = args;
  if (args.length !== 3 || acquire === undefined || acquire['type'] === 'SpreadElement') {
    return UNSUPPORTED;
  }
  if (isPlainFunction(release) && (release['params'] as unknown[]).length > 1) {
    return { kind: 'exit' };
  }
  if (!isPlainFunction(use)) return UNSUPPORTED;
  const useParams = use['params'] as readonly NodeRecord[];
  const useParam = useParams[0];
  const useBody = use['body'] as NodeRecord;
  if (useParams.length !== 1 || useParam?.['type'] !== 'Identifier') return UNSUPPORTED;
  if (useBody['type'] === 'BlockStatement') return UNSUPPORTED;
  const binding = String(useParam['name']);
  const acquireQuery = operandQuery(acquire, bindings);
  const useQuery = operandQuery(useBody, bindings);
  if (acquireQuery === undefined || useQuery === undefined) return UNSUPPORTED;
  const released = analyzeRelease(sourceCode, bindings, release, binding);
  if (released.kind !== 'text') return released;
  const useText = renameReferences(sourceCode, useBody, binding, `${binding}.value`);
  if (useText === undefined) return UNSUPPORTED;
  const text = opBlock(
    [`ErrorOf<${acquireQuery}>`, `ErrorOf<${useQuery}>`],
    [`Deps<${acquireQuery}>`, `Deps<${useQuery}>`],
    ['use'],
    [
      `await using ${binding} = await use(resource(${sourceCode.getText(asNode(acquire))}, ${released.text}));`,
      `return await use(${useText});`,
    ],
  );
  return { kind: 'text', text };
}

/** The op text replacing `ensuring(operand, cleanup)`, or undefined. */
export function ensuringOp(
  sourceCode: SourceCode,
  bindings: Bindings,
  args: readonly NodeRecord[],
): string | undefined {
  const [operand, cleanup] = args;
  if (args.length !== 2 || operand === undefined || cleanup === undefined) return undefined;
  if (operand['type'] === 'SpreadElement' || cleanup['type'] === 'SpreadElement') return undefined;
  const query = operandQuery(operand, bindings);
  if (query === undefined) return undefined;
  return opBlock(
    [`ErrorOf<${query}>`],
    [`Deps<${query}>`],
    ['use'],
    [
      `try { return await use(${sourceCode.getText(asNode(operand))}); } finally { await use(${sourceCode.getText(asNode(cleanup))}); }`,
    ],
  );
}
