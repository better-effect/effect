import { asNode, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { contextAccessOf, coreNames, isOpBody, opBodyAt } from '../../kit/core-ops.ts';
import { declaredVariablesAt, scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { lineEnding, sourceFor, styleForMaker } from '../migrate-imports/support.ts';
import { gateImport, initialState, isLatchMaker, makerOwnsCall } from './gate-bindings.ts';
import type { GateEnv } from './gate-bindings.ts';

export interface GateEdit {
  readonly range: readonly [number, number];
  readonly text: string;
}

export type GatePlan =
  | { readonly kind: 'auto'; readonly name: string; readonly edits: readonly GateEdit[] }
  | { readonly kind: 'pending'; readonly name: string }
  | { readonly kind: 'pending-import'; readonly name: string }
  | { readonly kind: 'manual'; readonly name: string; readonly reason: string };

type Bindings = ReadonlyMap<string, EffectBinding>;

const METHOD_TEXT: Readonly<Record<string, string>> = Object.freeze({
  open: 'open',
  openUnsafe: 'open',
  unsafeOpen: 'open',
  close: 'close',
  closeUnsafe: 'close',
  unsafeClose: 'close',
});

function nameOf(node: NodeRecord): string {
  if (node['type'] === 'Identifier' && typeof node['name'] === 'string') return node['name'];
  if (node['type'] === 'MemberExpression') {
    const object = node['object'];
    const property = node['property'];
    if (isRecord(object) && isRecord(property)) {
      const base = nameOf(object);
      const key = typeof property['name'] === 'string' ? property['name'] : undefined;
      if (base !== '' && key !== undefined) return `${base}.${key}`;
    }
  }
  return '';
}

function callMember(
  call: NodeRecord,
  bindings: Bindings,
): { module: string; member: string } | undefined {
  return resolveCalleeMember(call['callee'], bindings);
}

function resolveCalleeMember(
  callee: unknown,
  bindings: Bindings,
): { module: string; member: string } | undefined {
  if (!isRecord(callee)) return undefined;
  return resolveEffectMember(asNode(callee), bindings);
}

function variableOf(env: GateEnv, declaration: NodeRecord, name: string) {
  return declaredVariablesAt(env.sourceCode, declaration).find(
    (candidate) => candidate.name === name,
  );
}

function variableHolder(value: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(value);
  return parent?.['type'] === 'VariableDeclarator' && parent['init'] === value ? parent : undefined;
}

function awaitedHolder(call: NodeRecord): NodeRecord | undefined {
  const use = parentOf(call);
  if (use?.['type'] !== 'CallExpression') return undefined;
  const args = nodesOf(use['arguments']);
  if (args.length !== 1 || args[0] !== call) return undefined;
  const awaited = parentOf(use);
  return awaited?.['type'] === 'AwaitExpression' && awaited['argument'] === use
    ? variableHolder(awaited)
    : undefined;
}

function holderOf(call: NodeRecord): NodeRecord | undefined {
  return variableHolder(call) ?? awaitedHolder(call);
}

function awaitedUseOf(
  env: GateEnv,
  node: NodeRecord,
):
  | {
      readonly range: readonly [number, number];
      readonly body: NodeRecord;
      readonly local: string;
      readonly awaited: NodeRecord;
    }
  | undefined {
  const call = parentOf(node);
  if (call?.['type'] !== 'CallExpression') return undefined;
  if (!isSoleAwaitedArgument(node, call)) return undefined;
  const names = coreNames(env.sourceCode.ast);
  const body = opBodyAt(call, names);
  if (body === undefined || !isOpBody(body, names)) return undefined;
  const access = validUseParameter(env, body, call);
  if (access === undefined) return undefined;
  const awaited = parentOf(call);
  if (awaited?.['type'] !== 'AwaitExpression') return undefined;
  return { range: rangeOf(awaited), body, local: access, awaited };
}

type AwaitedUse = NonNullable<ReturnType<typeof awaitedUseOf>>;

function isSoleAwaitedArgument(node: NodeRecord, call: NodeRecord): boolean {
  const args = nodesOf(call['arguments']);
  const awaited = parentOf(call);
  return (
    args.length === 1 &&
    args[0] === node &&
    awaited?.['type'] === 'AwaitExpression' &&
    awaited['argument'] === call
  );
}

function validUseParameter(env: GateEnv, body: NodeRecord, call: NodeRecord): string | undefined {
  const access = contextAccessOf(body, 'use');
  const callee = call['callee'];
  if (
    access?.kind !== 'destructured' ||
    !isRecord(callee) ||
    callee['type'] !== 'Identifier' ||
    callee['name'] !== access.name
  ) {
    return undefined;
  }
  const variable = visibleVariable(scopeAt(env.sourceCode, callee), access.name);
  if (
    variable === undefined ||
    !variable.defs.some((definition) => definition.type === 'Parameter') ||
    variable.references.some((reference) => reference.isWrite())
  ) {
    return undefined;
  }
  return access.name;
}

function signalEdit(
  env: GateEnv,
  body: NodeRecord,
): { readonly name: string; readonly edit?: GateEdit; readonly reason?: string } {
  const param = nodesOf(body['params'])[0];
  if (!isRecord(param) || param['type'] !== 'ObjectPattern' || isRecord(param['typeAnnotation'])) {
    return { name: '', reason: 'the context at its wait has a type' };
  }
  const existing = existingSignal(param);
  if (existing !== undefined) return existing;
  if (restIsRead(env, param))
    return { name: '', reason: 'the rest of the context at its wait is read' };
  return addedSignal(env, body, param);
}

function existingSignal(
  param: NodeRecord,
): { readonly name: string; readonly reason?: string } | undefined {
  for (const property of nodesOf(param['properties'])) {
    if (
      property['type'] !== 'Property' ||
      !isRecord(property['key']) ||
      property['key']['name'] !== 'signal'
    ) {
      continue;
    }
    const value = property['value'];
    if (isRecord(value) && value['type'] === 'AssignmentPattern') {
      return { name: '', reason: '`signal` is not the signal of the op at its wait' };
    }
    const local =
      isRecord(value) && value['type'] === 'Identifier' && typeof value['name'] === 'string'
        ? value['name']
        : 'signal';
    return { name: local };
  }
  return undefined;
}

function restIsRead(env: GateEnv, param: NodeRecord): boolean {
  const rest = nodesOf(param['properties']).find((property) => property['type'] === 'RestElement');
  if (rest === undefined || !isRecord(rest['argument'])) return false;
  const argumentName = rest['argument']['name'];
  if (typeof argumentName !== 'string') return false;
  const variable = declaredVariablesAt(env.sourceCode, param).find(
    (candidate) => candidate.name === argumentName,
  );
  return variable?.references.some((reference) => !reference.isWrite()) ?? false;
}

function addedSignal(
  env: GateEnv,
  body: NodeRecord,
  param: NodeRecord,
): { readonly name: string; readonly edit: GateEdit } {
  const scope = scopeAt(env.sourceCode, body);
  const hasFreeSignal =
    scope?.through.some((reference) => reference.identifier.name === 'signal') ?? false;
  const local = hasFreeSignal ? 'gateSignal' : 'signal';
  const properties = nodesOf(param['properties']);
  const rest = properties.find((property) => property['type'] === 'RestElement');
  const point = rest === undefined ? rangeOf(param)[1] - 1 : rangeOf(rest)[0];
  const before = env.sourceCode.text.slice(rangeOf(param)[0], point).trimEnd();
  const separator = signalSeparator(before);
  const text = `${separator}signal${local === 'signal' ? '' : `: ${local}`}`;
  return { name: local, edit: { range: [point, point], text } };
}

function signalSeparator(before: string): string {
  if (before.endsWith('{')) return '';
  return before.endsWith(',') ? ' ' : ', ';
}

function releaseUseEdit(env: GateEnv, awaited: NodeRecord, receiver: string): GateEdit | undefined {
  const statement = parentOf(awaited);
  if (statement?.['type'] !== 'ExpressionStatement' || statement['expression'] !== awaited) {
    return undefined;
  }
  const text = `if (${receiver}.closed) ${receiver}.pulse();`;
  const branch = parentOf(statement);
  if (
    branch?.['type'] === 'IfStatement' &&
    branch['consequent'] === statement &&
    isRecord(branch['alternate'])
  ) {
    const test = branch['test'];
    const alternate = branch['alternate'];
    if (!isRecord(test)) return undefined;
    return {
      range: rangeOf(branch),
      text: `if (${env.sourceCode.getText(asNode(test))}) { ${text} } else ${env.sourceCode.getText(asNode(alternate))}`,
    };
  }
  return { range: rangeOf(statement), text };
}

function referenceReason(
  env: GateEnv,
  reference: { readonly identifier: unknown; isWrite: () => boolean },
): string | undefined {
  const use = referenceUse(reference);
  if (use === undefined) return 'it is used as a value';
  const { identifier, owner } = use;
  if (owner?.['type'] === 'MemberExpression' && owner['object'] === identifier) {
    return memberReferenceReason(env, owner);
  }
  return owner?.['type'] === 'CallExpression'
    ? callReferenceReason(env, owner)
    : 'it is used as a value';
}

function memberReferenceReason(env: GateEnv, owner: NodeRecord): string | undefined {
  if (owner['computed'] === true) return 'it is used as a value';
  const name = memberName(owner);
  const call = parentOf(owner);
  if (name === 'whenOpen') return '`whenOpen` has no automatic rewrite';
  if (!isMemberCall(call, owner)) return standaloneMemberReason(name);
  return calledMemberReason(env, call, owner, name);
}

function memberName(owner: NodeRecord): string {
  const member = owner['property'];
  return isRecord(member) && typeof member['name'] === 'string' ? member['name'] : '';
}

function isMemberCall(call: NodeRecord | undefined, owner: NodeRecord): call is NodeRecord {
  return call?.['type'] === 'CallExpression' && call['callee'] === owner;
}

function standaloneMemberReason(name: string): string {
  if (name === 'await' || name === 'release' || METHOD_TEXT[name] !== undefined) {
    return `\`${name}\` needs the \`await use(...)\` of an op body around it`;
  }
  return 'it is used as a value';
}

function calledMemberReason(
  env: GateEnv,
  call: NodeRecord,
  owner: NodeRecord,
  name: string,
): string | undefined {
  const wrapped = awaitedUseOf(env, owner);
  if (wrapped !== undefined && name === 'await') return signalEdit(env, wrapped.body).reason;
  return statementResultReason(wrapped, call, `the result of \`${name}\` is read`);
}

function callReferenceReason(env: GateEnv, call: NodeRecord): string | undefined {
  const member = callMember(call, env.bindings);
  if (member?.module !== 'Latch') return 'it is used as a value';
  return latchCallReason(env, call, member.member);
}

function latchCallReason(env: GateEnv, call: NodeRecord, member: string): string | undefined {
  if (member === 'isLatch') return '`isLatch` has no automatic rewrite';
  if (member === 'whenOpen') return '`whenOpen` has no automatic rewrite';
  const wrapped = awaitedUseOf(env, call);
  if (member === 'await') return awaitCallReason(env, wrapped);
  if (member === 'release')
    return wrapped === undefined
      ? '`release` needs the `await use(...)` of an op body around it'
      : undefined;
  if (member === 'isOpen') {
    return parentOf(call)?.['type'] === 'ExpressionStatement'
      ? 'the result of `isOpen` starts a statement'
      : undefined;
  }
  if (METHOD_TEXT[member] !== undefined)
    return statementResultReason(wrapped, call, `the result of \`${member}\` is read`);
  return 'it is used as a value';
}

function awaitCallReason(env: GateEnv, wrapped: AwaitedUse | undefined): string | undefined {
  return wrapped === undefined
    ? '`await` needs the `await use(...)` of an op body around it'
    : signalEdit(env, wrapped.body).reason;
}

function statementResultReason(
  wrapped: AwaitedUse | undefined,
  call: NodeRecord,
  reason: string,
): string | undefined {
  const statement = wrapped === undefined ? parentOf(call) : parentOf(wrapped.awaited);
  return statement?.['type'] === 'ExpressionStatement' ? undefined : reason;
}

function simpleMakerEdit(env: GateEnv, maker: NodeRecord, gateName: string): GateEdit {
  const start = initialState(env.sourceCode, maker);
  const text = start === undefined ? `${gateName}()` : `${gateName}({ startOpen: ${start} })`;
  const holder = holderOf(maker);
  const value = holder?.['init'];
  return { range: isRecord(value) ? rangeOf(value) : rangeOf(maker), text };
}

function referenceEdit(
  env: GateEnv,
  reference: { readonly identifier: unknown; isWrite: () => boolean },
  variableName: string,
): readonly GateEdit[] | undefined {
  const use = referenceUse(reference);
  if (reference.isWrite() || use === undefined) return undefined;
  const { identifier, owner } = use;
  if (owner?.['type'] === 'MemberExpression' && owner['object'] === identifier) {
    return memberReferenceEdit(env, owner, variableName);
  }
  return owner?.['type'] === 'CallExpression'
    ? callReferenceEdit(env, owner, variableName)
    : undefined;
}

function referenceUse(reference: {
  readonly identifier: unknown;
  isWrite: () => boolean;
}): { readonly identifier: NodeRecord; readonly owner: NodeRecord | undefined } | undefined {
  if (!isRecord(reference.identifier)) return undefined;
  return { identifier: reference.identifier, owner: parentOf(reference.identifier) };
}

function memberReferenceEdit(
  env: GateEnv,
  owner: NodeRecord,
  variableName: string,
): readonly GateEdit[] | undefined {
  const name = memberName(owner);
  const parent = parentOf(owner);
  const direct = directMemberEdit(parent, owner, name, variableName);
  if (direct !== undefined) return direct;
  return wrappedMemberEdit(env, owner, name, variableName);
}

function directMemberEdit(
  parent: NodeRecord | undefined,
  owner: NodeRecord,
  name: string,
  variableName: string,
): readonly GateEdit[] | undefined {
  if (owner['computed'] === true) return undefined;
  if (isMemberCall(parent, owner)) {
    const method = METHOD_TEXT[name];
    return method === undefined
      ? undefined
      : [{ range: rangeOf(parent), text: `${variableName}.${method}()` }];
  }
  return name === 'isOpen'
    ? [{ range: rangeOf(owner), text: `!${variableName}.closed` }]
    : undefined;
}

function wrappedMemberEdit(
  env: GateEnv,
  owner: NodeRecord,
  name: string,
  variableName: string,
): readonly GateEdit[] | undefined {
  const wrapped = awaitedUseOf(env, owner);
  if (wrapped === undefined) return undefined;
  if (name === 'await') return waitEdits(env, wrapped, variableName);
  if (name === 'release') {
    const edit = releaseUseEdit(env, wrapped.awaited, variableName);
    return edit === undefined ? undefined : [edit];
  }
  const method = METHOD_TEXT[name];
  return method === undefined
    ? undefined
    : [{ range: wrapped.range, text: `${variableName}.${method}()` }];
}

function callReferenceEdit(
  env: GateEnv,
  call: NodeRecord,
  variableName: string,
): readonly GateEdit[] | undefined {
  const member = callMember(call, env.bindings);
  if (member?.module !== 'Latch') return undefined;
  return latchCallEdit(env, call, member.member, variableName);
}

function latchCallEdit(
  env: GateEnv,
  call: NodeRecord,
  member: string,
  variableName: string,
): readonly GateEdit[] | undefined {
  if (member === 'isLatch') return [];
  if (member === 'isOpen') return [{ range: rangeOf(call), text: `!${variableName}.closed` }];
  const wrapped = awaitedUseOf(env, call);
  if (member === 'await') return awaitCallEdit(env, wrapped, variableName);
  if (member === 'release') return releaseCallEdit(env, wrapped, variableName);
  const method = METHOD_TEXT[member];
  const range = wrapped?.range ?? rangeOf(call);
  return method === undefined ? undefined : [{ range, text: `${variableName}.${method}()` }];
}

function awaitCallEdit(
  env: GateEnv,
  wrapped: AwaitedUse | undefined,
  variableName: string,
): readonly GateEdit[] | undefined {
  return wrapped === undefined ? undefined : waitEdits(env, wrapped, variableName);
}

function releaseCallEdit(
  env: GateEnv,
  wrapped: AwaitedUse | undefined,
  variableName: string,
): readonly GateEdit[] | undefined {
  if (wrapped === undefined) return undefined;
  const edit = releaseUseEdit(env, wrapped.awaited, variableName);
  return edit === undefined ? undefined : [edit];
}

function waitEdits(
  env: GateEnv,
  wrapped: AwaitedUse,
  variableName: string,
): readonly GateEdit[] | undefined {
  const signal = signalEdit(env, wrapped.body);
  if (signal.reason !== undefined) return undefined;
  const edits: GateEdit[] = [
    { range: wrapped.range, text: `await ${variableName}.wait({ ${signal.name} })` },
  ];
  if (signal.edit !== undefined) edits.push(signal.edit);
  return edits;
}

export function planGate(env: GateEnv, call: NodeRecord): GatePlan | undefined {
  return isLatchMaker(call, env.bindings) ? makerPlan(env, call) : otherLatchPlan(env, call);
}

function otherLatchPlan(env: GateEnv, call: NodeRecord): GatePlan | undefined {
  const member = callMember(call, env.bindings);
  if (member?.module !== 'Latch' || !isLatchReadName(member.member)) return undefined;
  if (makerOwnsCall(call, env)) return undefined;
  const arg = nodesOf(call['arguments'])[0];
  const name = arg === undefined ? 'latch' : nameOf(arg);
  let reason = 'the call that makes it cannot be followed';
  if (member.member === 'isLatch') reason = '`isLatch` has no automatic rewrite';
  else if (member.member === 'whenOpen') reason = '`whenOpen` has no automatic rewrite';
  return { kind: 'manual', name, reason };
}

interface MakerHolder {
  readonly holder: NodeRecord;
  readonly id: NodeRecord;
  readonly declaration: NodeRecord;
  readonly name: string;
  readonly variable: NonNullable<ReturnType<typeof variableOf>>;
}

function makerPlan(env: GateEnv, call: NodeRecord): GatePlan {
  const argumentsList = nodesOf(call['arguments']);
  if (
    argumentsList.length > 1 ||
    argumentsList.some((argument) => argument['type'] === 'SpreadElement')
  ) {
    return { kind: 'manual', name: 'latch', reason: 'its arguments are spread' };
  }
  if (isInsideEffectGenerator(asNode(call), env.bindings)) {
    return { kind: 'pending', name: 'latch' };
  }
  const held = makerHolder(env, call);
  if ('kind' in held) return held;
  return rewriteHolder(env, call, held);
}

function makerHolder(env: GateEnv, call: NodeRecord): MakerHolder | GatePlan {
  const holder = holderOf(call);
  const id = holder?.['id'];
  if (!isPlainConstHolder(holder, id) || !isRecord(id)) {
    return { kind: 'manual', name: 'latch', reason: 'no plain `const` holds it' };
  }
  const declaration = parentOf(holder);
  if (declaration === undefined)
    return { kind: 'manual', name: 'latch', reason: 'no plain `const` holds it' };
  const idNode = id;
  const name = String(idNode['name']);
  if (isExported(declaration)) {
    return { kind: 'manual', name, reason: 'it is exported' };
  }
  if (holder['definite'] === true)
    return { kind: 'manual', name, reason: 'no plain `const` holds it' };
  const variable = variableOf(env, holder, name);
  if (variable === undefined) return { kind: 'manual', name, reason: 'no plain `const` holds it' };
  if (hasExtraWrite(variable, idNode)) {
    return { kind: 'manual', name, reason: 'it is used as a value' };
  }
  return { holder, id: idNode, declaration, name, variable };
}

function isPlainConstHolder(holder: NodeRecord | undefined, id: unknown): holder is NodeRecord {
  if (!isRecord(id) || id['type'] !== 'Identifier' || id['typeAnnotation'] !== undefined)
    return false;
  const declaration = holder === undefined ? undefined : parentOf(holder);
  return (
    holder !== undefined &&
    declaration?.['type'] === 'VariableDeclaration' &&
    declaration['kind'] === 'const'
  );
}

function isExported(declaration: NodeRecord): boolean {
  return parentOf(declaration)?.['type'] === 'ExportNamedDeclaration';
}

function hasExtraWrite(
  variable: NonNullable<ReturnType<typeof variableOf>>,
  id: NodeRecord,
): boolean {
  return variable.references.some(
    (reference) => reference.isWrite() && reference.identifier !== asNode(id),
  );
}

function rewriteHolder(env: GateEnv, call: NodeRecord, held: MakerHolder): GatePlan {
  const { id, name, variable } = held;
  const importPlan = gateImportPlan(env, call, name);
  if (importPlan.kind !== 'ready') return importPlan;
  const edits: GateEdit[] = [...importPlan.edits, simpleMakerEdit(env, call, importPlan.local)];
  for (const reference of variable.references) {
    if (reference.identifier === asNode(id)) continue;
    const reason = referenceReason(env, reference);
    if (reason !== undefined) return { kind: 'manual', name, reason };
    const edit = referenceEdit(env, reference, name);
    if (edit === undefined) return { kind: 'manual', name, reason: 'it is used as a value' };
    edits.push(...edit);
  }
  return { kind: 'auto', name, edits };
}

type GateImportPlan =
  | { readonly kind: 'ready'; readonly local: string; readonly edits: readonly GateEdit[] }
  | Extract<GatePlan, { kind: 'pending-import' }>
  | Extract<GatePlan, { kind: 'manual' }>;

function gateImportPlan(env: GateEnv, call: NodeRecord, name: string): GateImportPlan {
  const binding = gateImport(env.sourceCode);
  const gateName = binding.local;
  if (binding.source !== '') {
    const visible = visibleVariable(scopeAt(env.sourceCode, call), gateName);
    if (visible?.defs.some((definition) => definition.type === 'ImportBinding') !== true) {
      return { kind: 'manual', name, reason: `the name \`${gateName}\` is hidden` };
    }
    return { kind: 'ready', local: gateName, edits: [] };
  }
  const declarations = importDeclarations(env);
  const style = styleForMaker(declarations);
  if (style === undefined) return { kind: 'pending-import', name };
  const source = sourceFor('@better-effect/sync', style);
  return { kind: 'ready', local: gateName, edits: importEdit(env, declarations, source, gateName) };
}

function importDeclarations(env: GateEnv): NodeRecord[] {
  return nodesOf(env.sourceCode.ast.body).filter(
    (statement) => statement['type'] === 'ImportDeclaration',
  );
}

function importEdit(
  env: GateEnv,
  declarations: readonly NodeRecord[],
  source: string,
  local: string,
): readonly GateEdit[] {
  const existing = declarations.find((statement) => importSource(statement) === source);
  const specifier = local === 'gate' ? 'gate' : `gate as ${local}`;
  if (existing !== undefined && existing['importKind'] !== 'type') {
    const named = nodesOf(existing['specifiers']).filter(
      (item) => item['type'] === 'ImportSpecifier',
    );
    if (named.length === nodesOf(existing['specifiers']).length && named.at(-1) !== undefined) {
      const last = named.at(-1);
      if (last !== undefined)
        return [{ range: [rangeOf(last)[1], rangeOf(last)[1]], text: `, ${specifier}` }];
    }
    const end = rangeOf(existing)[1];
    return [
      {
        range: [end, end],
        text: `${lineEnding(env.sourceCode.text)}import { ${specifier} } from '${source}';`,
      },
    ];
  }
  const last = declarations.at(-1);
  const end = last === undefined ? 0 : rangeOf(last)[1];
  const prefix = end === 0 ? '' : lineEnding(env.sourceCode.text);
  return [{ range: [end, end], text: `${prefix}import { ${specifier} } from '${source}';` }];
}

function importSource(statement: NodeRecord): string | undefined {
  return statement['type'] === 'ImportDeclaration' ? nameOfImport(statement['source']) : undefined;
}

function nameOfImport(node: unknown): string | undefined {
  return isRecord(node) && typeof node['value'] === 'string' ? node['value'] : undefined;
}

function isLatchReadName(member: string): boolean {
  return new Set([
    'open',
    'openUnsafe',
    'unsafeOpen',
    'close',
    'closeUnsafe',
    'unsafeClose',
    'release',
    'await',
    'isOpen',
  ]).has(member);
}
