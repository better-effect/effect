import type { SourceCode } from '@oxlint/plugins';
import { identifierName, isRecord, nodesOf, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isHiddenInModule } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { importRewriteEdits, nameUseOf } from '../../kit/import-kind.ts';
import type { SpecifierFate } from '../../kit/import-kind.ts';
import { descendantsOf, spanningReplacement } from './edits.ts';
import { factoryConstName, staticLayerNames } from './factory.ts';
import { declarationText, readServiceClass } from './service-class.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface OwnClass {
  readonly members: ReadonlySet<string>;
  readonly range: readonly [number, number];
}

export interface StaticFix {
  readonly node: NodeRecord;
  readonly messageId: 'autoStaticLayerUse' | 'autoServiceImport';
  readonly range: readonly [number, number];
  readonly text: string;
}

export interface StaticHints {
  readonly statics: ReadonlyMap<string, string>;

  readonly services: ReadonlySet<string>;
}

export function staticHintsOf(
  staticLayerImports: readonly string[],
  serviceImports: readonly string[],
): StaticHints {
  const statics = new Map<string, string>();
  for (const entry of staticLayerImports) {
    const cut = entry.indexOf(':');
    const dot = entry.indexOf('.');
    if (cut <= 0 || dot <= 0 || dot >= cut - 1 || cut === entry.length - 1) continue;
    statics.set(entry.slice(0, cut), entry.slice(cut + 1));
  }
  return { statics, services: new Set(serviceImports.filter((name) => name !== '')) };
}

function classOf(statement: NodeRecord): NodeRecord | undefined {
  const inner = isRecord(statement['declaration']) ? statement['declaration'] : statement;
  return inner['type'] === 'ClassDeclaration' ? inner : undefined;
}

function ownClassOf(
  sourceCode: SourceCode,
  record: NodeRecord,
  name: string,
  bindings: Bindings,
): OwnClass | undefined {
  const service = readServiceClass(record, bindings);
  const implemented = record['implements'];
  if (
    service?.kind !== 'service' ||
    service.shape === undefined ||
    declarationText(sourceCode, record, service.shape) === undefined ||
    (Array.isArray(implemented) && implemented.length > 0)
  ) {
    return undefined;
  }
  const members = nodesOf(isRecord(record['body']) ? record['body']['body'] : []);
  const names = staticLayerNames(sourceCode, name, members, bindings);
  return names === undefined ? undefined : { members: new Set(names), range: rangeOf(record) };
}

function ownClasses(
  sourceCode: SourceCode,
  program: NodeRecord,
  bindings: Bindings,
): ReadonlyMap<string, OwnClass> {
  const found = new Map<string, OwnClass>();
  for (const statement of nodesOf(program['body'])) {
    const record = classOf(statement);
    const name = record === undefined ? undefined : identifierName(record['id']);
    if (record === undefined || name === undefined) continue;
    const own = ownClassOf(sourceCode, record, name, bindings);
    if (own !== undefined) found.set(name, own);
  }
  return found;
}

interface ImportedName {
  readonly declaration: NodeRecord;
  readonly specifier: NodeRecord;
}

function recordImports(
  inner: NodeRecord,
  imported: Map<string, ImportedName>,
  declared: Set<string>,
): void {
  for (const specifier of nodesOf(inner['specifiers'])) {
    const local = identifierName(specifier['local']);
    if (local === undefined) continue;
    if (inner['importKind'] === 'type' || specifier['type'] !== 'ImportSpecifier') {
      declared.add(local);
    } else {
      imported.set(local, { declaration: inner, specifier });
    }
  }
}

function declaredNames(inner: NodeRecord): readonly (string | undefined)[] {
  return inner['type'] === 'VariableDeclaration'
    ? nodesOf(inner['declarations']).map((declarator) => identifierName(declarator['id']))
    : [identifierName(inner['id'])];
}

function topLevelNames(program: NodeRecord): {
  readonly imported: ReadonlyMap<string, ImportedName>;
  readonly declared: ReadonlySet<string>;
} {
  const imported = new Map<string, ImportedName>();
  const declared = new Set<string>();
  for (const statement of nodesOf(program['body'])) {
    const inner = isRecord(statement['declaration']) ? statement['declaration'] : statement;
    if (inner['type'] === 'ImportDeclaration') {
      recordImports(inner, imported, declared);
      continue;
    }
    for (const local of declaredNames(inner)) {
      if (local !== undefined) declared.add(local);
    }
  }
  return { imported, declared };
}

interface MemberUse {
  readonly local: string;
  readonly member: string;
}

function isMemberUse(node: NodeRecord): MemberUse | undefined {
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const local = identifierName(node['object']);
  const member = identifierName(node['property']);
  if (local === undefined || member === undefined || !isRecord(node['object'])) return undefined;
  return isHiddenInModule(node['object'], local) ? undefined : { local, member };
}

interface StaticScope {
  readonly own: ReadonlyMap<string, OwnClass>;
  readonly imported: ReadonlyMap<string, ImportedName>;
  readonly declared: ReadonlySet<string>;
  readonly hints: StaticHints;

  readonly added: Map<NodeRecord, Set<string>>;
}

function ownUseText(mine: OwnClass, use: MemberUse, node: NodeRecord): string | undefined {
  const [from, to] = rangeOf(node);
  const inside = from >= mine.range[0] && to <= mine.range[1];
  return mine.members.has(use.member) && !inside
    ? factoryConstName(use.local, use.member)
    : undefined;
}

function importedUseText(scope: StaticScope, use: MemberUse): string | undefined {
  const className = scope.hints.statics.get(`${use.local}.${use.member}`);
  const source = scope.imported.get(use.local);
  if (className === undefined || source === undefined) return undefined;
  const constant = factoryConstName(className, use.member);
  const existing = scope.imported.get(constant);
  if (
    scope.declared.has(constant) ||
    (existing !== undefined && existing.declaration !== source.declaration)
  ) {
    return undefined;
  }
  const names = scope.added.get(source.declaration) ?? new Set<string>();
  if (existing === undefined) names.add(constant);
  scope.added.set(source.declaration, names);
  return constant;
}

function importTargets(scope: StaticScope): ReadonlySet<NodeRecord> {
  const declarations = new Set<NodeRecord>(scope.added.keys());
  for (const name of scope.hints.services) {
    const source = scope.imported.get(name);
    if (source !== undefined) declarations.add(source.declaration);
  }
  return declarations;
}

function isFreeRead(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  if (parent['type'] === 'MemberExpression')
    return parent['property'] !== node || parent['computed'] === true;
  if (parent['type'] === 'Property') return parent['key'] !== node || parent['shorthand'] === true;
  return parent['type'] !== 'TSTypeReference' && parent['type'] !== 'ImportSpecifier';
}

function orphanConstants(scope: StaticScope, all: readonly NodeRecord[]): void {
  for (const [key, className] of scope.hints.statics) {
    const [local = '', member = ''] = key.split('.');
    const source = scope.imported.get(local);
    const constant = factoryConstName(className, member);
    if (
      source === undefined ||
      scope.declared.has(constant) ||
      scope.imported.has(constant) ||
      !all.some((node) => identifierName(node) === constant && isFreeRead(node))
    ) {
      continue;
    }
    const names = scope.added.get(source.declaration) ?? new Set<string>();
    names.add(constant);
    scope.added.set(source.declaration, names);
  }
}

export function staticFixes(
  sourceCode: SourceCode,
  program: NodeRecord,
  bindings: Bindings,
  hints: StaticHints,
): readonly StaticFix[] {
  const { imported, declared } = topLevelNames(program);
  const scope: StaticScope = {
    own: ownClasses(sourceCode, program, bindings),
    imported,
    declared,
    hints,
    added: new Map(),
  };
  const all = descendantsOf(program);
  const fixes: StaticFix[] = [];
  const rewrittenObjects = new Set<NodeRecord>();
  for (const node of all) {
    const use = isMemberUse(node);
    if (use === undefined) continue;
    const mine = scope.own.get(use.local);
    const text = mine === undefined ? importedUseText(scope, use) : ownUseText(mine, use, node);
    if (text === undefined) continue;
    const object = node['object'];
    if (isRecord(object)) rewrittenObjects.add(object);
    fixes.push({ node, messageId: 'autoStaticLayerUse', range: rangeOf(node), text });
  }
  orphanConstants(scope, all);
  for (const declaration of importTargets(scope)) {
    const fix = importFix(
      sourceCode,
      declaration,
      all,
      rewrittenObjects,
      hints,
      scope.added.get(declaration),
    );
    if (fix !== undefined) fixes.push(fix);
  }
  return fixes;
}

function serviceFate(
  all: readonly NodeRecord[],
  declaration: NodeRecord,
  specifier: NodeRecord,
  rewritten: ReadonlySet<NodeRecord>,
): SpecifierFate | undefined {
  const local = identifierName(specifier['local']) ?? '';
  const mentioned = nameUseOf(all, declaration, local) !== 'none';
  if (specifier['importKind'] === 'type') return mentioned ? undefined : 'drop';
  const left = nameUseOf(all, declaration, local, (node) => rewritten.has(node));
  if (left === 'value') return undefined;
  return left === 'type' || mentioned ? 'type' : 'drop';
}

function serviceFates(
  declaration: NodeRecord,
  all: readonly NodeRecord[],
  rewritten: ReadonlySet<NodeRecord>,
  hints: StaticHints,
): ReadonlyMap<NodeRecord, SpecifierFate> {
  const fates = new Map<NodeRecord, SpecifierFate>();
  for (const specifier of nodesOf(declaration['specifiers'])) {
    const local = identifierName(specifier['local']);
    if (local === undefined || !hints.services.has(local)) continue;
    if (specifier['type'] !== 'ImportSpecifier') continue;
    const fate = serviceFate(all, declaration, specifier, rewritten);
    if (fate !== undefined) fates.set(specifier, fate);
  }
  return fates;
}

function importFix(
  sourceCode: SourceCode,
  declaration: NodeRecord,
  all: readonly NodeRecord[],
  rewritten: ReadonlySet<NodeRecord>,
  hints: StaticHints,
  constants: ReadonlySet<string> | undefined,
): StaticFix | undefined {
  const fates = serviceFates(declaration, all, rewritten, hints);
  const edits = importRewriteEdits(sourceCode.text, declaration, fates, [...(constants ?? [])]);
  const spanned = spanningReplacement(sourceCode.text, edits);
  return spanned === undefined
    ? undefined
    : { node: declaration, messageId: 'autoServiceImport', ...spanned };
}
