import type { Reference, SourceCode } from '@oxlint/plugins';
import { asNode, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { BARE_IMPORT_MODULES, fateOf, lookup } from '../../mapping.ts';
import type { GuideAnchor } from '../../mapping.ts';
import {
  GENERATED_BY_NAME,
  knownFor,
  MODULES_WITH_ENTRIES,
  RETIRED,
  importedName,
  isEffectSource,
  isNamespaceUse,
  isZodNamespaceUse,
  moduleFate,
  specifiersOf,
  stringValue,
  useAt,
} from './support.ts';
import type { DeclaredNode, Finding } from './support.ts';

/** An effect import declaration with at least one unreferenced specifier. */
export interface DeadDeclaration {
  readonly declaration: NodeRecord;
  readonly specifiers: readonly NodeRecord[];
  readonly dead: readonly NodeRecord[];
  readonly full: boolean;
}

/** Identifiers that refer to effect bindings; the input of the manual-member scan. */
export type ReferenceIds = Array<{ readonly identifier: NodeRecord }>;

type Bindings = Map<string, EffectBinding>;

/** Finding for a specifier shape that cannot be migrated automatically; undefined for a specifier to track. */
function shapeFinding(specifier: NodeRecord, source: string): Finding | undefined {
  if (specifier['type'] === 'ImportDefaultSpecifier') {
    return {
      node: asNode(specifier),
      position: rangeOf(specifier)[0],
      messageId: 'fallbackImportShape',
    };
  }
  const unmapped =
    specifier['type'] === 'ImportSpecifier' &&
    source === 'effect' &&
    !MODULES_WITH_ENTRIES.has(importedName(specifier));
  if (!unmapped) return undefined;
  return {
    node: asNode(specifier),
    position: rangeOf(specifier)[0],
    messageId: 'fallbackModule',
    data: { module: importedName(specifier), fate: moduleFate(importedName(specifier)) },
  };
}

/**
 * True for a bare top-level name of `effect` (`pipe`). Its import is reported while a use is left; once the rewrites
 * removed every use it is dead like any other specifier and is dropped (T-1399).
 */
function isBareImport(specifier: NodeRecord, source: string): boolean {
  return (
    source === 'effect' &&
    specifier['type'] === 'ImportSpecifier' &&
    BARE_IMPORT_MODULES.has(importedName(specifier))
  );
}

function scanDeclaration(
  sourceCode: SourceCode,
  statement: NodeRecord,
  source: string,
  findings: Finding[],
  referenceIds: ReferenceIds,
): DeadDeclaration | undefined {
  const specifiers = specifiersOf(statement);
  const dead: NodeRecord[] = [];
  for (const specifier of specifiers) {
    const references = sourceCode
      .getDeclaredVariables(specifier as unknown as DeclaredNode)
      .flatMap((variable) => variable.references);
    const bareAndDead = references.length === 0 && isBareImport(specifier, source);
    const finding = bareAndDead ? undefined : shapeFinding(specifier, source);
    if (finding !== undefined) {
      findings.push(finding);
      continue;
    }
    if (references.length === 0) dead.push(specifier);
    for (const reference of references) {
      referenceIds.push({ identifier: reference.identifier as unknown as NodeRecord });
    }
  }
  if (dead.length === 0) return undefined;
  return { declaration: statement, specifiers, dead, full: dead.length === specifiers.length };
}

/** Effect declarations: dead / live / manual specifiers. */
export function scanDeclarations(
  sourceCode: SourceCode,
  body: readonly NodeRecord[],
  findings: Finding[],
  referenceIds: ReferenceIds,
): DeadDeclaration[] {
  const deadDeclarations: DeadDeclaration[] = [];
  for (const statement of body) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    const source = stringValue(statement['source']);
    if (!isEffectSource(source)) continue;
    const dead = scanDeclaration(sourceCode, statement, source, findings, referenceIds);
    if (dead !== undefined) deadDeclarations.push(dead);
  }
  return deadDeclarations;
}

function recordFirstUse(
  firstUse: Map<string, NodeRecord>,
  name: string,
  identifier: NodeRecord,
): void {
  const known = firstUse.get(name);
  if (known === undefined || rangeOf(identifier)[0] < rangeOf(known)[0]) {
    firstUse.set(name, identifier);
  }
}

function isUnboundEffectModule(name: string, bindings: Bindings): boolean {
  return MODULES_WITH_ENTRIES.has(name) && !(name in globalThis) && !bindings.has(name);
}

function isImportableName(identifier: NodeRecord, name: string): boolean {
  return (
    isZodNamespaceUse(identifier, name) ||
    ((knownFor(name) !== undefined || GENERATED_BY_NAME.has(name)) &&
      !isNamespaceUse(identifier, name))
  );
}

/** Unresolved identifiers: names to import, and unbound effect modules used as namespaces. */
export function scanUnresolved(
  sourceCode: SourceCode,
  bindings: Bindings,
  findings: Finding[],
  referenceIds: ReferenceIds,
): Map<string, NodeRecord> {
  const through: readonly Reference[] = sourceCode.scopeManager.globalScope?.through ?? [];
  const firstUse = new Map<string, NodeRecord>();
  for (const reference of through) {
    const identifier = reference.identifier as unknown as NodeRecord;
    const name = String(identifier['name']);
    if (RETIRED.has(name)) {
      findings.push({
        node: asNode(identifier),
        position: rangeOf(identifier)[0],
        messageId: 'retiredName',
        data: { name },
      });
    } else if (isImportableName(identifier, name)) {
      recordFirstUse(firstUse, name, identifier);
    } else if (isUnboundEffectModule(name, bindings)) {
      bindings.set(name, { local: name, module: name, source: 'effect', shape: 'named' });
      referenceIds.push({ identifier });
    } else if (bindings.has(name)) {
      referenceIds.push({ identifier });
    }
  }
  return firstUse;
}

/** Manual members: uses of effect APIs that have no automatic migration. */
export function scanManualMembers(
  referenceIds: ReferenceIds,
  bindings: Bindings,
  findings: Finding[],
): void {
  for (const { identifier } of referenceIds) {
    const use = useAt(identifier, bindings);
    if (use === undefined) continue;
    const entry = lookup(use.module, use.member);
    if (entry !== undefined && entry.fix !== 'manual' && entry.rule !== 'migrate-imports') {
      continue;
    }
    const anchor: GuideAnchor = entry?.anchor ?? fateOf(use.module)?.anchor ?? 'not-yet-covered';
    findings.push({
      node: asNode(use.node),
      position: rangeOf(use.node)[0],
      messageId: 'fallbackMember',
      data: { api: `${use.module}.${use.member}`, anchor },
    });
  }
}
