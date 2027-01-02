import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, nameOrValueOf, nodesOf, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { resolveEffectMember } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { declaredNames } from '../../kit/emitted-names.ts';
import { ERASED_WRAPPERS } from '../../kit/platform-globals.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';

export type GateBindings = ReadonlyMap<string, EffectBinding>;

export interface GateEnv {
  readonly sourceCode: SourceCode;
  readonly bindings: GateBindings;
}

interface MakerVariable {
  readonly defs: readonly { readonly node: unknown }[];
  readonly references: readonly { readonly identifier: unknown; isWrite: () => boolean }[];
}

const SYNC_MAKERS: ReadonlySet<string> = new Set(['Latch.makeUnsafe', 'Effect.unsafeMakeLatch']);
const EFFECTFUL_MAKERS: ReadonlySet<string> = new Set(['Latch.make', 'Effect.makeLatch']);

const LATCH_READS: ReadonlySet<string> = new Set([
  'open',
  'openUnsafe',
  'unsafeOpen',
  'close',
  'closeUnsafe',
  'unsafeClose',
  'release',
  'await',
  'isOpen',
  'whenOpen',
  'isLatch',
]);

export function isEffectfulMaker(call: NodeRecord, bindings: GateBindings): boolean {
  const member = resolvedCallMember(call, bindings);
  return member !== undefined && EFFECTFUL_MAKERS.has(`${member.module}.${member.member}`);
}

export function isLatchMaker(call: NodeRecord, bindings: GateBindings): boolean {
  const member = resolvedCallMember(call, bindings);
  if (member === undefined) return false;
  const key = `${member.module}.${member.member}`;
  return SYNC_MAKERS.has(key) || EFFECTFUL_MAKERS.has(key);
}

function memberOf(node: NodeRecord, bindings: GateBindings): string | undefined {
  if (node['type'] !== 'MemberExpression') return undefined;
  const resolved = resolveEffectMember(asNode(node), bindings);
  if (resolved !== undefined) return resolved.member;
  if (node['computed'] === true) return undefined;
  const property = node['property'];
  return isRecord(property) && typeof property['name'] === 'string' ? property['name'] : undefined;
}

export function isLatchRead(node: NodeRecord, env: GateEnv): boolean {
  const member = memberOf(node, env.bindings);
  const receiver = node['object'];
  return (
    member !== undefined &&
    LATCH_READS.has(member) &&
    isRecord(receiver) &&
    isProvenLatchValue(receiver, env, new Set())
  );
}

export function unwrapGateValue(node: NodeRecord): NodeRecord {
  let current = node;
  while (ERASED_WRAPPERS.has(String(current['type']))) {
    const inner = current['expression'];
    if (!isRecord(inner)) break;
    current = inner;
  }
  return current;
}

export function makerOwnsArgument(argument: NodeRecord, env: GateEnv): boolean {
  const value = unwrapGateValue(argument);
  if (value['type'] !== 'Identifier') return containsLatchMaker(value, env.bindings);
  const scope = scopeAt(env.sourceCode, value);
  const variable = visibleVariable(scope, String(value['name']));
  return variable !== undefined && variableHasMaker(variable, env.bindings);
}

function variableHasMaker(variable: MakerVariable, bindings: GateBindings): boolean {
  if (
    variable.defs.some((definition) => {
      const declaration = definition.node;
      return (
        isRecord(declaration) &&
        declaration['type'] === 'VariableDeclarator' &&
        containsLatchMaker(declaration['init'], bindings)
      );
    })
  )
    return true;
  return variable.references.some((reference) => {
    if (!reference.isWrite()) return false;
    if (!isRecord(reference.identifier)) return false;
    const assignment = parentOf(reference.identifier);
    return (
      assignment?.['type'] === 'AssignmentExpression' &&
      assignment['left'] === reference.identifier &&
      containsLatchMaker(assignment['right'], bindings)
    );
  });
}

function containsLatchMaker(value: unknown, bindings: GateBindings): boolean {
  if (!isRecord(value)) return false;
  if (value['type'] === 'CallExpression') {
    if (isLatchMaker(value, bindings)) return true;
    const args = nodesOf(value['arguments']);
    return args.length === 1 && containsLatchMaker(args[0], bindings);
  }
  if (
    ERASED_WRAPPERS.has(String(value['type'])) ||
    value['type'] === 'AwaitExpression' ||
    value['type'] === 'YieldExpression'
  ) {
    return containsLatchMaker(value['expression'] ?? value['argument'], bindings);
  }
  return containsMakerInBranches(value, bindings);
}

function containsMakerInBranches(value: NodeRecord, bindings: GateBindings): boolean {
  if (value['type'] === 'ConditionalExpression') {
    return (
      containsLatchMaker(value['consequent'], bindings) ||
      containsLatchMaker(value['alternate'], bindings)
    );
  }
  if (value['type'] === 'LogicalExpression') {
    return (
      containsLatchMaker(value['left'], bindings) || containsLatchMaker(value['right'], bindings)
    );
  }
  if (value['type'] === 'SequenceExpression') {
    return nodesOf(value['expressions']).some((part) => containsLatchMaker(part, bindings));
  }
  return value['type'] === 'AssignmentExpression' && containsLatchMaker(value['right'], bindings);
}

function isProvenLatchValue(node: NodeRecord, env: GateEnv, seen: ReadonlySet<string>): boolean {
  const value = unwrapGateValue(node);
  if (value['type'] === 'Identifier') {
    const name = String(value['name']);
    if (seen.has(name)) return false;
    const variable = visibleVariable(scopeAt(env.sourceCode, value), name);
    return variable !== undefined && provenLatchVariable(variable, name, env, seen);
  }
  if (value === node && ERASED_WRAPPERS.has(String(value['type']))) return false;
  return provenLatchExpression(value, env, seen);
}

function provenLatchVariable(
  variable: MakerVariable,
  name: string,
  env: GateEnv,
  seen: ReadonlySet<string>,
): boolean {
  const values = latchValuesOf(variable);
  if (values === undefined) return false;
  const next = new Set(seen);
  next.add(name);
  return values.every((value) => isProvenLatchValue(value, env, next));
}

function latchValuesOf(variable: MakerVariable): readonly NodeRecord[] | undefined {
  const inits = declaratorInits(variable);
  if (inits === undefined) return undefined;
  const rights = assignmentRights(variable);
  if (rights === undefined) return undefined;
  const values = [...inits, ...rights];
  return values.length > 0 ? values : undefined;
}

function declaratorInits(variable: MakerVariable): readonly NodeRecord[] | undefined {
  const values: NodeRecord[] = [];
  for (const definition of variable.defs) {
    const init = declaratorInit(definition.node);
    if (init === undefined) return undefined;
    values.push(init);
  }
  return values;
}

function declaratorInit(declaration: unknown): NodeRecord | undefined {
  if (!isRecord(declaration) || declaration['type'] !== 'VariableDeclarator') return undefined;
  const init = declaration['init'];
  return isRecord(init) ? init : undefined;
}

function assignmentRights(variable: MakerVariable): readonly NodeRecord[] | undefined {
  const values: NodeRecord[] = [];
  for (const reference of variable.references) {
    if (!reference.isWrite()) continue;
    if (
      variable.defs.some(
        (definition) =>
          isRecord(definition.node) &&
          definition.node['type'] === 'VariableDeclarator' &&
          definition.node['id'] === reference.identifier,
      )
    ) {
      continue;
    }
    const right = writtenRight(reference);
    if (right === undefined) return undefined;
    values.push(right);
  }
  return values;
}

export function writtenRight(
  reference: MakerVariable['references'][number],
): NodeRecord | undefined {
  if (!isRecord(reference.identifier)) return undefined;
  const assignment = parentOf(reference.identifier);
  if (!isRecord(assignment) || assignment['type'] !== 'AssignmentExpression') return undefined;
  if (assignment['left'] !== reference.identifier || !isRecord(assignment['right'])) {
    return undefined;
  }
  return assignment['right'];
}

function provenLatchExpression(
  value: NodeRecord,
  env: GateEnv,
  seen: ReadonlySet<string>,
): boolean {
  if (value['type'] === 'Identifier' || ERASED_WRAPPERS.has(String(value['type']))) {
    return isProvenLatchValue(value, env, seen);
  }
  if (value['type'] === 'CallExpression') return isLatchMaker(value, env.bindings);
  return provenControlLatch(value, env, seen);
}

function provenControlLatch(value: NodeRecord, env: GateEnv, seen: ReadonlySet<string>): boolean {
  if (value['type'] === 'AwaitExpression' || value['type'] === 'YieldExpression') {
    return provenChild(value['argument'], env, seen);
  }
  if (value['type'] === 'SequenceExpression') {
    return provenChild(nodesOf(value['expressions']).at(-1), env, seen);
  }
  if (value['type'] === 'ConditionalExpression' || value['type'] === 'LogicalExpression') {
    return provenBothSides(value, env, seen);
  }
  return value['type'] === 'AssignmentExpression' && provenChild(value['right'], env, seen);
}

function provenBothSides(value: NodeRecord, env: GateEnv, seen: ReadonlySet<string>): boolean {
  const left = value['type'] === 'ConditionalExpression' ? value['consequent'] : value['left'];
  const right = value['type'] === 'ConditionalExpression' ? value['alternate'] : value['right'];
  return provenChild(left, env, seen) && provenChild(right, env, seen);
}

function provenChild(child: unknown, env: GateEnv, seen: ReadonlySet<string>): boolean {
  return isRecord(child) && provenLatchExpression(child, env, seen);
}

export function makerOwnsCall(call: NodeRecord, env: GateEnv): boolean {
  const member = resolvedCallMember(call, env.bindings);
  if (member?.module !== 'Latch' || !LATCH_READS.has(member.member)) {
    return false;
  }
  return nodesOf(call['arguments']).some((argument) => makerOwnsArgument(argument, env));
}

export function resolvedCallMember(
  call: NodeRecord,
  bindings: GateBindings,
): ReturnType<typeof resolveEffectMember> {
  const callee = call['callee'];
  return isRecord(callee) ? resolveEffectMember(asNode(callee), bindings) : undefined;
}

export function initialState(sourceCode: SourceCode, call: NodeRecord): string | undefined {
  const args = nodesOf(call['arguments']);
  if (args.length !== 1 || args[0]?.['type'] === 'SpreadElement') return undefined;
  const first = args[0];
  if (first === undefined) return undefined;
  return initialValue(sourceCode, first);
}

function initialValue(sourceCode: SourceCode, first: NodeRecord): string | undefined {
  const text = sourceCode.getText(asNode(first));
  if (first['type'] === 'Literal') return first['value'] === true ? text : undefined;
  if (first['type'] === 'Identifier' && nameOrValueOf(first) === 'undefined') {
    return initialUndefinedValue(sourceCode, first);
  }
  if (first['type'] === 'UnaryExpression' && first['operator'] === 'void') {
    return `(${text}, false)`;
  }
  return `!!(${text})`;
}

function initialUndefinedValue(sourceCode: SourceCode, first: NodeRecord): string | undefined {
  const variable = visibleVariable(scopeAt(sourceCode, first), 'undefined');
  return (variable?.defs.length ?? 0) > 0 ? '(undefined) === true' : undefined;
}

export function importedGateLocals(sourceCode: SourceCode, factory = 'gate'): readonly string[] {
  return nodesOf(sourceCode.ast.body)
    .filter(isSyncValueImport)
    .flatMap((statement) => nodesOf(statement['specifiers']))
    .flatMap((specifier) => gateLocalOf(specifier, factory) ?? []);
}

export function gateLocalOf(specifier: NodeRecord, factory = 'gate'): string | undefined {
  if (specifier['type'] !== 'ImportSpecifier' || specifier['importKind'] === 'type')
    return undefined;
  return nameOrValueOf(specifier['imported']) === factory
    ? nameOrValueOf(specifier['local'])
    : undefined;
}

function isSyncValueImport(statement: NodeRecord): boolean {
  if (statement['type'] !== 'ImportDeclaration' || statement['importKind'] === 'type') return false;
  const source = nameOrValueOf(statement['source']);
  return source === '@better-effect/sync' || source === '@better-effect/kit/sync';
}

export function freshName(
  sourceCode: SourceCode,
  nameAt: (attempt: number) => string,
  avoid?: string,
): string {
  const names = declaredNames(sourceCode);
  const unresolved = new Set(
    (sourceCode.scopeManager.globalScope?.through ?? []).map(
      (reference) => reference.identifier.name,
    ),
  );
  let attempt = 0;
  let name = nameAt(attempt);
  while (name === avoid || names.has(name) || unresolved.has(name)) {
    attempt += 1;
    name = nameAt(attempt);
  }
  return name;
}

export function freshGateLocal(sourceCode: SourceCode, factory = 'gate'): string {
  return freshName(sourceCode, (attempt) => {
    if (attempt === 0) return factory;
    return attempt === 1 ? `${factory}Op` : `${factory}Op${String(attempt)}`;
  });
}

export function freshSignalLocal(sourceCode: SourceCode, avoid?: string): string {
  return freshName(
    sourceCode,
    (attempt) => (attempt === 0 ? 'gateSignal' : `gateSignal${String(attempt + 1)}`),
    avoid,
  );
}
