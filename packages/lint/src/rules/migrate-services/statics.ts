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
    const service = readServiceClass(record, bindings);
    const implemented = record['implements'];
    if (
      service?.kind !== 'service' ||
      service.shape === undefined ||
      declarationText(sourceCode, record, service.shape) === undefined ||
      (Array.isArray(implemented) && implemented.length > 0)
    ) {
      continue;
    }
    const members = (
      isRecord(record['body']) ? record['body']['body'] : []
    ) as readonly NodeRecord[];
    const names = staticLayerNames(sourceCode, name, members, bindings);
    if (names !== undefined) found.set(name, { members: new Set(names), range: rangeOf(record) });
  }
  return found;
}

interface ImportedName {
  readonly declaration: NodeRecord;
  readonly specifier: NodeRecord;
  /** True for an inline `type` specifier, which a first pass may have written before the uses were rewritten. */
  readonly inlineType: boolean;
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
    } else if (inner['type'] === 'VariableDeclaration') {
      for (const declarator of inner['declarations'] as readonly NodeRecord[]) {
        const local = identifierName(declarator['id']);
        if (local !== undefined) declared.add(local);
      }
    } else {
      const local = identifierName(inner['id']);
      if (local !== undefined) declared.add(local);
    }
  }
  return { imported, declared };
}

function isMemberUse(
  node: NodeRecord,
): { readonly local: string; readonly member: string } | undefined {
  if (node['type'] !== 'MemberExpression' || node['computed'] === true) return undefined;
  const local = identifierName(node['object']);
  const member = identifierName(node['property']);
  return local === undefined || member === undefined ? undefined : { local, member };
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
  const own = ownClasses(sourceCode, program, bindings);
  const { imported, declared } = topLevelNames(program);
  const all = descendantsOf(program);
  const fixes: StaticFix[] = [];
  const rewrittenObjects = new Set<NodeRecord>();
  const added = new Map<NodeRecord, Set<string>>();
  for (const node of all) {
    const use = isMemberUse(node);
    if (use === undefined) continue;
    const mine = own.get(use.local);
    let text: string | undefined;
    if (mine !== undefined) {
      const [from, to] = rangeOf(node);
      if (mine.members.has(use.member) && !(from >= mine.range[0] && to <= mine.range[1])) {
        text = factoryConstName(use.local, use.member);
      }
    } else {
      const className = hints.statics.get(`${use.local}.${use.member}`);
      const source = imported.get(use.local);
      if (className !== undefined && source !== undefined) {
        const constant = factoryConstName(className, use.member);
        const existing = imported.get(constant);
        if (
          !declared.has(constant) &&
          (existing === undefined || existing.declaration === source.declaration)
        ) {
          text = constant;
          const names = added.get(source.declaration) ?? new Set<string>();
          if (existing === undefined) names.add(constant);
          added.set(source.declaration, names);
        }
      }
    }
    if (text === undefined) continue;
    const object = node['object'];
    if (isRecord(object)) rewrittenObjects.add(object);
    fixes.push({ node, messageId: 'autoStaticLayerUse', range: rangeOf(node), text });
  }
  const declarations = new Set<NodeRecord>(added.keys());
  for (const name of hints.services) {
    const source = imported.get(name);
    if (source !== undefined && !source.inlineType) declarations.add(source.declaration);
  }
  for (const declaration of declarations) {
    const fix = importFix(
      sourceCode,
      declaration,
      all,
      rewrittenObjects,
      hints,
      added.get(declaration),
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

function importFix(
  sourceCode: SourceCode,
  declaration: NodeRecord,
  all: readonly NodeRecord[],
  rewritten: ReadonlySet<NodeRecord>,
  hints: StaticHints,
  constants: ReadonlySet<string> | undefined,
): StaticFix | undefined {
  const specifiers = declaration['specifiers'] as readonly NodeRecord[];
  const edits: Edit[] = [];
  for (const specifier of specifiers) {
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
  const last = specifiers.filter((s) => s['type'] === 'ImportSpecifier').at(-1);
  if (last !== undefined && constants !== undefined && constants.size > 0) {
    const end = rangeOf(last)[1];
    edits.push({ range: [end, end], text: [...constants].map((name) => `, ${name}`).join('') });
  }
  const spanned = spanningReplacement(sourceCode.text, edits);
  return spanned === undefined
    ? undefined
    : { node: declaration, messageId: 'autoServiceImport', ...spanned };
}
