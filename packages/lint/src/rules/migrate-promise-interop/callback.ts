import type { SourceCode } from '@oxlint/plugins';
import { emittedName } from '../../kit/emitted-names.ts';
import { asNode, childNodes, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { airlockCall } from '../../kit/airlock-text.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { childOf } from '../../kit/node-guards.ts';
import { separateWords } from '../../kit/separate-words.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export type CallbackProblem = 'resume' | 'finalizer';

export type CallbackOutcome = 'value' | 'failure' | 'defect';

export type CallbackResult =
  | { readonly text: string; readonly outcome: CallbackOutcome }
  | { readonly problem: CallbackProblem };

const SIGNAL_NAME = 'signal';

const FUNCTIONS: ReadonlySet<string> = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

const RETHROW_CLASSIFY = '(cause) => { throw cause; }';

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

function effectMember(
  call: NodeRecord,
  bindings: Bindings,
): { module: string; member: string } | undefined {
  const callee = call['callee'];
  if (
    call['type'] !== 'CallExpression' ||
    !isRecord(callee) ||
    (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier')
  ) {
    return undefined;
  }
  return resolveEffectMember(asNode(callee), bindings);
}

function ownValueReturns(body: NodeRecord): readonly NodeRecord[] {
  const found: NodeRecord[] = [];
  const walk = (node: NodeRecord): void => {
    for (const child of childNodes(node)) {
      if (FUNCTIONS.has(String(child['type']))) continue;
      if (child['type'] === 'ReturnStatement' && isRecord(child['argument'])) found.push(child);
      walk(child);
    }
  };
  walk(body);
  return found;
}

interface ResumeScan {
  readonly edits: Edit[];
  readonly tags: string[];
  usesReject: boolean;
  valid: boolean;
}

function resumeCall(reference: NodeRecord): { call: NodeRecord; inner: NodeRecord } | undefined {
  const call = parentOf(reference);
  const args = nodesOf(call?.['arguments']);
  const inner = args[0];
  if (call?.['callee'] !== reference || args.length !== 1) return undefined;
  return inner === undefined ? undefined : { call, inner };
}

function effectOutcome(
  inner: NodeRecord,
  bindings: Bindings,
): { member: string; value: NodeRecord | undefined } | undefined {
  const used = effectMember(inner, bindings);
  const values = nodesOf(inner['arguments']);
  if (used?.module !== 'Effect' || values.length > 1) return undefined;
  return { member: used.member, value: values[0] };
}

function failResume(
  call: NodeRecord,
  value: NodeRecord,
  valueText: string,
  scan: ResumeScan,
): void {
  const className = nameOf(value['callee']);
  if (className === undefined) {
    scan.valid = false;
    return;
  }
  if (!scan.tags.includes(className)) scan.tags.push(className);
  scan.usesReject = true;
  scan.edits.push({ range: rangeOf(call), text: `reject(${valueText})` });
}

function outcomeEdit(
  call: NodeRecord,
  outcome: { member: string; value: NodeRecord | undefined },
  valueText: string,
  scan: ResumeScan,
): void {
  const { member, value } = outcome;
  if (member === 'succeed') {
    scan.edits.push({ range: rangeOf(call), text: `resolve(${valueText})` });
  } else if (member === 'die' && value !== undefined) {
    scan.usesReject = true;
    scan.edits.push({ range: rangeOf(call), text: `reject(${valueText})` });
  } else if (member === 'fail' && value?.['type'] === 'NewExpression') {
    failResume(call, value, valueText, scan);
  } else scan.valid = false;
}

function resumeEdit(
  reference: NodeRecord,
  source: SourceCode,
  bindings: Bindings,
  scan: ResumeScan,
): void {
  const outer = resumeCall(reference);
  const outcome = outer === undefined ? undefined : effectOutcome(outer.inner, bindings);
  if (outer === undefined || outcome === undefined) {
    scan.valid = false;
    return;
  }
  const valueText = outcome.value === undefined ? '' : source.getText(asNode(outcome.value));
  outcomeEdit(outer.call, outcome, valueText, scan);
}

function classifyText(tags: readonly string[], failureType: string): string {
  if (tags.length === 0) return RETHROW_CLASSIFY;
  const checks = tags.map((tag) => `cause.name === '${tag}'`);
  const tagTest = checks.length === 1 ? (checks[0] ?? '') : `(${checks.join(' || ')})`;
  return `(cause) => { if (typeof cause === 'object' && cause !== null && 'name' in cause && ${tagTest}) return cause as ${failureType}; throw cause; }`;
}

function applyEdits(text: string, from: number, to: number, edits: readonly Edit[]): string {
  const sorted = separateWords(text, edits).toSorted(
    (leftEdit, rightEdit) => leftEdit.range[0] - rightEdit.range[0],
  );
  let converted = '';
  let position = from;
  for (const edit of sorted) {
    if (edit.range[0] < position) continue;
    converted += text.slice(position, edit.range[0]) + edit.text;
    position = edit.range[1];
  }
  return converted + text.slice(position, to);
}

interface Callback {
  readonly params: readonly NodeRecord[];
  readonly resume: string;
  readonly body: NodeRecord;
}

function parseCallback(fn: NodeRecord): Callback | undefined {
  if (
    (fn['type'] !== 'ArrowFunctionExpression' && fn['type'] !== 'FunctionExpression') ||
    fn['async'] === true ||
    fn['generator'] === true
  ) {
    return undefined;
  }
  const params = nodesOf(fn['params']);
  const resume = nameOf(params[0]);
  const body = fn['body'];
  if (resume === undefined || !isRecord(body) || params.length > 2) return undefined;
  if (body['type'] !== 'BlockStatement' && body['type'] !== 'CallExpression') return undefined;
  return { params, resume, body };
}

function finalizerEdit(
  statement: NodeRecord,
  signalName: string,
  sourceCode: SourceCode,
  bindings: Bindings,
): Edit | undefined {
  const returned = childOf(statement, 'argument');
  if (returned === undefined) return undefined;
  const used = effectMember(returned, bindings);
  const args = nodesOf(returned['arguments']);
  const finalizer = args[0];
  if (used?.module !== 'Effect' || used.member !== 'sync' || args.length !== 1) return undefined;
  if (finalizer === undefined) return undefined;
  return {
    range: rangeOf(statement),
    text: `${signalName}.addEventListener('abort', ${sourceCode.getText(asNode(finalizer))}, { once: true });`,
  };
}

function finalizerEdits(
  body: NodeRecord,
  signalName: string,
  sourceCode: SourceCode,
  bindings: Bindings,
): Edit[] | undefined {
  const edits: Edit[] = [];
  for (const statement of body['type'] === 'BlockStatement' ? ownValueReturns(body) : []) {
    const edit = finalizerEdit(statement, signalName, sourceCode, bindings);
    if (edit === undefined) return undefined;
    edits.push(edit);
  }
  return edits;
}

function scanResumes(
  node: NodeRecord,
  resume: string,
  sourceCode: SourceCode,
  bindings: Bindings,
  scan: ResumeScan,
): void {
  if (isReference(node, resume)) {
    resumeEdit(node, sourceCode, bindings, scan);
    return;
  }
  for (const child of childNodes(node)) scanResumes(child, resume, sourceCode, bindings, scan);
}

function callbackTypes(call: NodeRecord): readonly NodeRecord[] {
  const typeArgs = call['typeArguments'] ?? call['typeParameters'];
  return isRecord(typeArgs) ? nodesOf(typeArgs['params']) : [];
}

function airlockText(
  call: NodeRecord,
  callback: Callback,
  scan: ResumeScan,
  signalName: string,
  needsSignal: boolean,
  sourceCode: SourceCode,
): string {
  const text = sourceCode.text;
  const [bodyStart, bodyEnd] = rangeOf(callback.body);
  const converted = applyEdits(text, bodyStart, bodyEnd, scan.edits);
  const [valueType, failureType] = callbackTypes(call);
  const promiseType = valueType === undefined ? '' : `<${text.slice(...rangeOf(valueType))}>`;
  const failureText =
    failureType === undefined ? scan.tags.join(' | ') : text.slice(...rangeOf(failureType));
  const executor = scan.usesReject ? '(resolve, reject)' : '(resolve)';
  const signalParam = callback.params[1] !== undefined || needsSignal ? `(${signalName})` : '()';
  return airlockCall(
    classifyText(scan.tags, failureText),
    `${signalParam} => new Promise${promiseType}(${executor} => ${converted})`,
    { name: emittedName(sourceCode, 'airlock') },
  );
}

function outcomeOf(scan: ResumeScan): CallbackOutcome {
  if (scan.tags.length > 0) return 'failure';
  if (scan.usesReject) return 'defect';
  return 'value';
}

export function callbackReplacement(
  call: NodeRecord,
  fn: NodeRecord,
  sourceCode: SourceCode,
  bindings: Bindings,
): CallbackResult | undefined {
  const callback = parseCallback(fn);
  if (callback === undefined) return undefined;
  const signalName = nameOf(callback.params[1]) ?? SIGNAL_NAME;
  const finalizers = finalizerEdits(callback.body, signalName, sourceCode, bindings);
  if (finalizers === undefined) return { problem: 'finalizer' };
  const scan: ResumeScan = { edits: [...finalizers], tags: [], usesReject: false, valid: true };
  scanResumes(callback.body, callback.resume, sourceCode, bindings, scan);
  if (!scan.valid) return { problem: 'resume' };
  return {
    text: airlockText(call, callback, scan, signalName, finalizers.length > 0, sourceCode),
    outcome: outcomeOf(scan),
  };
}
