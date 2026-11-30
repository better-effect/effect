import { asNode, isRecord } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding, EffectMember } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** An `Effect.gen` / `Effect.fn` / `Effect.fnUntraced` call whose generator can be rewritten. */
export interface GenSite {
  /** `gen` has no parameters to carry over; `fn` moves them to an outer arrow function. */
  readonly kind: 'gen' | 'fn';
  /** The generator function expression. */
  readonly fn: NodeRecord;
  /** Function name of the op body: the span name or the generator's own name, when it is a usable identifier. */
  readonly name: string | undefined;
}

/** Outcome of looking at a call. */
export type SiteLookup =
  | { readonly kind: 'none' }
  | { readonly kind: 'manual'; readonly messageId: 'fallbackGenShape' | 'fallbackYield' }
  | { readonly kind: 'site'; readonly site: GenSite };

const NONE: SiteLookup = { kind: 'none' };
const SHAPE: SiteLookup = { kind: 'manual', messageId: 'fallbackGenShape' };
const YIELD: SiteLookup = { kind: 'manual', messageId: 'fallbackYield' };

const RESERVED: ReadonlySet<string> = new Set([
  'arguments',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'eval',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
  'let',
  'static',
  'implements',
  'interface',
  'package',
  'private',
  'protected',
  'public',
]);

/** Identifier built from a span name: non-identifier characters removed, the next letter upper-cased; undefined when none is usable. */
export function functionNameOf(text: string): string | undefined {
  const parts = text.split(/[^A-Za-z0-9_$]+/).filter((part) => part !== '');
  const name = parts
    .map((part, index) => (index === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join('');
  return /^[A-Za-z_$][\w$]*$/.test(name) && !RESERVED.has(name) ? name : undefined;
}

function generatorName(fn: NodeRecord): string | undefined {
  const id = fn['id'];
  return isRecord(id) && typeof id['name'] === 'string' ? functionNameOf(id['name']) : undefined;
}

/** `function* () {...}.bind(x)`: the usual way to carry `this` into a generator. */
function isBoundGenerator(node: unknown): boolean {
  if (!isRecord(node) || node['type'] !== 'CallExpression') return false;
  const callee = node['callee'];
  return (
    isRecord(callee) && callee['type'] === 'MemberExpression' && isGeneratorFn(callee['object'])
  );
}

/** True for a generator function expression (async or not). */
export function isGeneratorFn(node: unknown): node is NodeRecord {
  return isRecord(node) && node['type'] === 'FunctionExpression' && node['generator'] === true;
}

function resolveCallee(callee: unknown, bindings: Bindings): EffectMember | undefined {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier') return undefined;
  return resolveEffectMember(asNode(callee), bindings);
}

function fromArgs(args: readonly unknown[], kind: 'gen' | 'fn', span?: string): SiteLookup {
  const fn: unknown = args[0];
  if (args.length === 1 && isBoundGenerator(fn)) return YIELD;
  if (args.length !== 1 || !isGeneratorFn(fn)) return SHAPE;
  if (fn['async'] === true) return YIELD;
  if (fn['returnType'] != null || fn['typeParameters'] != null) return SHAPE;
  const name = kind === 'gen' ? undefined : (span ?? generatorName(fn));
  return { kind: 'site', site: { kind, fn, name } };
}

/** Function name from the `'span'` argument of `Effect.fn('span')`. */
function spanName(call: NodeRecord): string | undefined {
  const args = call['arguments'] as readonly unknown[];
  const first = args[0];
  if (args.length !== 1 || !isRecord(first) || typeof first['value'] !== 'string') return undefined;
  return functionNameOf(first['value']);
}

/** Classifies a call as a rewritable generator site, a manual shape, or something this rule ignores. */
export function lookupSite(call: NodeRecord, bindings: Bindings): SiteLookup {
  if (call['type'] !== 'CallExpression') return NONE;
  const args = call['arguments'] as readonly unknown[];
  const callee = call['callee'];
  if (isRecord(callee) && callee['type'] === 'CallExpression') {
    const inner = resolveCallee(callee['callee'], bindings);
    return inner?.module === 'Effect' && inner.member === 'fn'
      ? fromArgs(args, 'fn', spanName(callee))
      : NONE;
  }
  const used = resolveCallee(callee, bindings);
  if (used?.module !== 'Effect') return NONE;
  if (used.member === 'gen') return fromArgs(args, 'gen');
  if (used.member === 'fnUntraced') return fromArgs(args, 'fn');
  if (used.member === 'fn' && isGeneratorFn(args[0])) return fromArgs(args, 'fn');
  return NONE;
}
