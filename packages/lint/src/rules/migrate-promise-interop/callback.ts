import type { SourceCode } from '@oxlint/plugins';
import { asNode, childNodes, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

const FUNCTIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

function nameOf(node: unknown): string | undefined {
  return isRecord(node) && node['type'] === 'Identifier' ? String(node['name']) : undefined;
}

function isReference(node: NodeRecord, name: string): boolean {
  if (nameOf(node) !== name) return false;
  const parent = parentOf(node);
  if (parent === undefined) return true;
  if (parent['type'] === 'MemberExpression' && parent['property'] === node) {
    return parent['computed'] === true;
  }
  return !(parent['type'] === 'Property' && parent['key'] === node && parent['computed'] !== true);
}

/** Replacement of one `resume(Effect.succeed(x))` / `resume(Effect.fail(e))` call, or undefined. */
function resumeEdit(
  reference: NodeRecord,
  source: SourceCode,
  bindings: Bindings,
): Edit | undefined {
  const call = parentOf(reference);
  if (call === undefined || call['type'] !== 'CallExpression' || call['callee'] !== reference) {
    return undefined;
  }
  const args = call['arguments'] as readonly NodeRecord[];
  const inner = args[0];
  if (args.length !== 1 || inner === undefined || inner['type'] !== 'CallExpression') {
    return undefined;
  }
  const callee = inner['callee'];
  if (
    !isRecord(callee) ||
    (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier')
  ) {
    return undefined;
  }
  const used = resolveEffectMember(asNode(callee), bindings);
  const values = inner['arguments'] as readonly NodeRecord[];
  const value = values[0];
  if (used?.module !== 'Effect' || values.length !== 1 || value === undefined) return undefined;
  const target = used.member === 'succeed' ? 'resolve' : used.member === 'fail' ? 'reject' : '';
  if (target === '') return undefined;
  return { range: rangeOf(call), text: `${target}(${source.getText(asNode(value))})` };
}

function hasOwnReturnValue(body: NodeRecord): boolean {
  const walk = (node: NodeRecord): boolean => {
    for (const child of childNodes(node)) {
      if (FUNCTIONS.has(String(child['type']))) continue;
      if (child['type'] === 'ReturnStatement' && isRecord(child['argument'])) return true;
      if (walk(child)) return true;
    }
    return false;
  };
  return walk(body);
}

/**
 * Text of the `fromPromise(...)` replacement of an `Effect.callback(fn)` call, or undefined when the callback
 * returns a value or uses `resume` in any way other than succeed / fail.
 */
export function callbackSuggestion(
  call: NodeRecord,
  fn: NodeRecord,
  sourceCode: SourceCode,
  bindings: Bindings,
): string | undefined {
  if (
    (fn['type'] !== 'ArrowFunctionExpression' && fn['type'] !== 'FunctionExpression') ||
    fn['async'] === true ||
    fn['generator'] === true
  ) {
    return undefined;
  }
  const params = fn['params'] as readonly NodeRecord[];
  const resume = nameOf(params[0]);
  const signalParam = params[1];
  const body = fn['body'];
  if (resume === undefined || !isRecord(body) || params.length > 2) return undefined;
  if (body['type'] === 'BlockStatement' && hasOwnReturnValue(body)) return undefined;
  if (body['type'] !== 'BlockStatement' && body['type'] !== 'CallExpression') return undefined;
  const edits: Edit[] = [];
  const status = { valid: true };
  const walk = (node: NodeRecord): void => {
    if (isReference(node, resume)) {
      const edit = resumeEdit(node, sourceCode, bindings);
      if (edit === undefined) status.valid = false;
      else edits.push(edit);
      return;
    }
    for (const child of childNodes(node)) walk(child);
  };
  walk(body);
  if (!status.valid) return undefined;
  const text = sourceCode.text;
  const [bodyStart, bodyEnd] = rangeOf(body);
  let converted = '';
  let position = bodyStart;
  for (const edit of [...edits].sort((a, b) => a.range[0] - b.range[0])) {
    if (edit.range[0] < position) continue;
    converted += text.slice(position, edit.range[0]) + edit.text;
    position = edit.range[1];
  }
  converted += text.slice(position, bodyEnd);
  const typeArgs = call['typeArguments'] ?? call['typeParameters'];
  const typeText = isRecord(typeArgs) ? text.slice(...rangeOf(typeArgs)) : '';
  const signal = signalParam === undefined ? '()' : `(${sourceCode.getText(asNode(signalParam))})`;
  return `fromPromise(${signal} => new Promise${typeText}((resolve, reject) => ${converted}), (cause) => { throw cause; })`;
}
