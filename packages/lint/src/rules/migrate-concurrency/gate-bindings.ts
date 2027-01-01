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

const MAKERS: ReadonlySet<string> = new Set(['make', 'makeUnsafe', 'makeLatch', 'unsafeMakeLatch']);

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

export function isLatchMaker(call: NodeRecord, bindings: GateBindings): boolean {
  const member = resolvedCallMember(call, bindings);
  return (
    member !== undefined &&
    MAKERS.has(member.member) &&
    (member.module === 'Latch' || member.module === 'Effect')
  );
}

function memberOf(node: NodeRecord, bindings: GateBindings): string | undefined {
  if (node['type'] !== 'MemberExpression') return undefined;
  const resolved = resolveEffectMember(asNode(node), bindings);
  if (resolved !== undefined) return resolved.member;
  if (node['computed'] === true) return undefined;
  const property = node['property'];
  return isRecord(property) && typeof property['name'] === 'string' ? property['name'] : undefined;
}

export function isLatchRead(node: NodeRecord, bindings: GateBindings): boolean {
  const member = memberOf(node, bindings);
  return member !== undefined && LATCH_READS.has(member);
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
  if (value['type'] === 'CallExpression' && isLatchMaker(value, env.bindings)) return true;
  if (value['type'] === 'Identifier') {
    const scope = scopeAt(env.sourceCode, value);
    const variable = visibleVariable(scope, String(value['name']));
    return variable !== undefined && variableHasMaker(variable, env.bindings);
  }
  return false;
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
  if (ERASED_WRAPPERS.has(String(value['type'])) || value['type'] === 'AwaitExpression') {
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

export function makerOwnsCall(call: NodeRecord, env: GateEnv): boolean {
  const member = resolvedCallMember(call, env.bindings);
  if (member?.module !== 'Latch' || !LATCH_READS.has(member.member)) {
    return false;
  }
  const first = nodesOf(call['arguments'])[0];
  return first !== undefined && makerOwnsArgument(first, env);
}

function resolvedCallMember(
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
  const scope = scopeAt(sourceCode, first);
  return scope?.set.get('undefined') === undefined ? undefined : '(undefined) === true';
}

export function gateImport(sourceCode: SourceCode): {
  readonly local: string;
  readonly source: string;
} {
  const imported = importedGate(sourceCode);
  if (imported !== undefined) return imported;
  return { local: freshGateLocal(sourceCode), source: '' };
}

function importedGate(
  sourceCode: SourceCode,
): { readonly local: string; readonly source: string } | undefined {
  for (const statement of nodesOf(sourceCode.ast.body)) {
    const source = valueImportSource(statement);
    if (source === undefined) continue;
    for (const specifier of nodesOf(statement['specifiers'])) {
      if (specifier['type'] !== 'ImportSpecifier' || specifier['importKind'] === 'type') continue;
      if (nameOrValueOf(specifier['imported']) !== 'gate') continue;
      const local = nameOrValueOf(specifier['local']);
      if (local !== undefined) return { local, source };
    }
  }
  return undefined;
}

function valueImportSource(statement: NodeRecord): string | undefined {
  if (statement['type'] !== 'ImportDeclaration' || statement['importKind'] === 'type')
    return undefined;
  const source = nameOrValueOf(statement['source']);
  return source === '@better-effect/sync' || source === '@better-effect/kit/sync'
    ? source
    : undefined;
}

function freshGateLocal(sourceCode: SourceCode): string {
  const names = declaredNames(sourceCode);
  const unresolved = new Set(
    (sourceCode.scopeManager.globalScope?.through ?? []).map(
      (reference) => reference.identifier.name,
    ),
  );
  let local = 'gate';
  for (let suffix = 1; names.has(local) || unresolved.has(local); suffix += 1) {
    local = suffix === 1 ? 'gateOp' : `gateOp${String(suffix)}`;
  }
  return local;
}
