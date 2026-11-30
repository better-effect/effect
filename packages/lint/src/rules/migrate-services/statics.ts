import type { SourceCode } from '@oxlint/plugins';
import { isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { descendantsOf, identifierName, spanningReplacement } from './edits.ts';
import type { Edit } from './edits.ts';
import { factoryConstName, staticLayerNames } from './factory.ts';
import { declarationText, readServiceClass } from './service-class.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** A service class of this file that the rule turns into an interface plus factory constants. */
interface OwnClass {
  readonly members: ReadonlySet<string>;
  readonly range: readonly [number, number];
}

/** One text replacement the static-member pass wants to report. */
export interface StaticFix {
  readonly node: NodeRecord;
  readonly messageId: 'autoStaticLayerUse' | 'autoServiceImport';
  readonly range: readonly [number, number];
  readonly text: string;
}

/** What the importer scan told the rule about this file (options `staticLayerImports` and `serviceImports`). */
export interface StaticHints {
  /** `"<local>.<member>"` to the service class name, parsed from `"<local>.<member>:<Class>"`. */
  readonly statics: ReadonlyMap<string, string>;
  /** Local names of imported service classes. */
  readonly services: ReadonlySet<string>;
}

/** Parses the two hint lists; entries of another shape are ignored. */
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

/** The rewrite description of `record` when its static layers become factory constants, else undefined. */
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
  const members = (isRecord(record['body']) ? record['body']['body'] : []) as readonly NodeRecord[];
  const names = staticLayerNames(sourceCode, name, members, bindings);
  return names === undefined ? undefined : { members: new Set(names), range: rangeOf(record) };
}

/** Service classes of the file whose static layers become factory constants (same conditions as the class rewrite). */
function ownClasses(
  sourceCode: SourceCode,
  program: NodeRecord,
  bindings: Bindings,
): ReadonlyMap<string, OwnClass> {
  const found = new Map<string, OwnClass>();
  for (const statement of program['body'] as readonly NodeRecord[]) {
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
  /** True for an inline `type` specifier, which a first pass may have written before the uses were rewritten. */
  readonly inlineType: boolean;
}

/** Records the specifiers of an import declaration as value imports or as declared names. */
function recordImports(
  inner: NodeRecord,
  imported: Map<string, ImportedName>,
  declared: Set<string>,
): void {
  for (const specifier of inner['specifiers'] as readonly NodeRecord[]) {
    const local = identifierName(specifier['local']);
    if (local === undefined) continue;
    if (inner['importKind'] === 'type' || specifier['type'] !== 'ImportSpecifier') {
      declared.add(local);
    } else {
      const inlineType = specifier['importKind'] === 'type';
      imported.set(local, { declaration: inner, specifier, inlineType });
    }
  }
}

/** Names a non-import top-level statement declares. */
function declaredNames(inner: NodeRecord): readonly (string | undefined)[] {
  return inner['type'] === 'VariableDeclaration'
    ? (inner['declarations'] as readonly NodeRecord[]).map((declarator) =>
        identifierName(declarator['id']),
      )
    : [identifierName(inner['id'])];
}

/** Value import specifiers by local name, and every other name the file declares at top level. */
function topLevelNames(program: NodeRecord): {
  readonly imported: ReadonlyMap<string, ImportedName>;
  readonly declared: ReadonlySet<string>;
} {
  const imported = new Map<string, ImportedName>();
  const declared = new Set<string>();
  for (const statement of program['body'] as readonly NodeRecord[]) {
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
  return local === undefined || member === undefined ? undefined : { local, member };
}

/** What the use scan reads and records while it rewrites static layer uses. */
interface StaticScope {
  readonly own: ReadonlyMap<string, OwnClass>;
  readonly imported: ReadonlyMap<string, ImportedName>;
  readonly declared: ReadonlySet<string>;
  readonly hints: StaticHints;
  /** Constants to add to each import declaration. */
  readonly added: Map<NodeRecord, Set<string>>;
}

/** Constant standing for a use of a static layer of a class declared in this file, outside the class itself. */
function ownUseText(mine: OwnClass, use: MemberUse, node: NodeRecord): string | undefined {
  const [from, to] = rangeOf(node);
  const inside = from >= mine.range[0] && to <= mine.range[1];
  return mine.members.has(use.member) && !inside
    ? factoryConstName(use.local, use.member)
    : undefined;
}

/** Constant standing for a use of a static layer of a listed imported class; records the import to extend. */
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

/** Import declarations that may need a fix: those getting constants, and those of a listed service class. */
function importTargets(scope: StaticScope): ReadonlySet<NodeRecord> {
  const declarations = new Set<NodeRecord>(scope.added.keys());
  for (const name of scope.hints.services) {
    const source = scope.imported.get(name);
    if (source !== undefined && !source.inlineType) declarations.add(source.declaration);
  }
  return declarations;
}

/** Whether `node` names a free variable read: neither a property label nor a type name. */
function isFreeRead(node: NodeRecord): boolean {
  const parent = parentOf(node);
  if (parent === undefined) return false;
  if (parent['type'] === 'MemberExpression')
    return parent['property'] !== node || parent['computed'] === true;
  if (parent['type'] === 'Property') return parent['key'] !== node || parent['shorthand'] === true;
  return parent['type'] !== 'TSTypeReference' && parent['type'] !== 'ImportSpecifier';
}

/**
 * Constants a use already reads without an import: an earlier pass rewrote `X.alb` to `xAlb`, but its import edit lost to
 * a larger edit of another rule over the same import block (the use edit did not overlap and was applied). The listed
 * static of an imported class still names the constant, so the import gets it now.
 */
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

/**
 * The fixes of the static members of service classes (T-1310): a use of a static layer (`X.alb`) becomes the factory
 * constant the class rewrite exports (`xAlb`) when the class is in this file or listed by `staticLayerImports`; the import
 * of such a class gets the constant added, and every import of a listed service class that no value use is left for becomes
 * a type import. Uses inside the class itself are left to the class rewrite.
 */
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

function hasValueUse(
  all: readonly NodeRecord[],
  declaration: NodeRecord,
  name: string,
  rewritten: ReadonlySet<NodeRecord>,
): boolean {
  const [from, to] = rangeOf(declaration);
  return all.some((node) => {
    if (identifierName(node) !== name || rewritten.has(node)) return false;
    const start = rangeOf(node)[0];
    if (start >= from && start < to) return false;
    const parent = parentOf(node);
    return !(parent?.['type'] === 'TSTypeReference' && parent['typeName'] === node);
  });
}

/** Edits that turn the listed service imports without a value use into type imports. */
function typeImportEdits(
  declaration: NodeRecord,
  all: readonly NodeRecord[],
  rewritten: ReadonlySet<NodeRecord>,
  hints: StaticHints,
): readonly Edit[] {
  const edits: Edit[] = [];
  for (const specifier of declaration['specifiers'] as readonly NodeRecord[]) {
    const local = identifierName(specifier['local']);
    if (
      local === undefined ||
      !hints.services.has(local) ||
      specifier['type'] !== 'ImportSpecifier' ||
      specifier['importKind'] === 'type' ||
      hasValueUse(all, declaration, local, rewritten)
    ) {
      continue;
    }
    const start = rangeOf(specifier)[0];
    edits.push({ range: [start, start], text: 'type ' });
  }
  return edits;
}

/** Edit that appends `constants` after the last import specifier. */
function constantsEdit(
  declaration: NodeRecord,
  constants: ReadonlySet<string> | undefined,
): Edit | undefined {
  const specifiers = declaration['specifiers'] as readonly NodeRecord[];
  const last = specifiers.filter((s) => s['type'] === 'ImportSpecifier').at(-1);
  if (last === undefined || constants === undefined || constants.size === 0) return undefined;
  const end = rangeOf(last)[1];
  return { range: [end, end], text: [...constants].map((name) => `, ${name}`).join('') };
}

function importFix(
  sourceCode: SourceCode,
  declaration: NodeRecord,
  all: readonly NodeRecord[],
  rewritten: ReadonlySet<NodeRecord>,
  hints: StaticHints,
  constants: ReadonlySet<string> | undefined,
): StaticFix | undefined {
  const edits: Edit[] = [...typeImportEdits(declaration, all, rewritten, hints)];
  const added = constantsEdit(declaration, constants);
  if (added !== undefined) edits.push(added);
  const spanned = spanningReplacement(sourceCode.text, edits);
  return spanned === undefined
    ? undefined
    : { node: declaration, messageId: 'autoServiceImport', ...spanned };
}
