import type { Reference, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isHostNode, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { BARE_IMPORT_MODULES, fateOf, lookup } from '../../mapping.ts';
import type { GuideAnchor, MappingEntry } from '../../mapping.ts';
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
import type { Finding } from './support.ts';
import { declaredVariablesAt } from '../../kit/node-guards.ts';
import { isTelemetrySource, telemetryReferences, telemetryReplacement } from './telemetry.ts';

export interface DeadDeclaration {
  readonly declaration: NodeRecord;
  readonly specifiers: readonly NodeRecord[];
  readonly dead: readonly NodeRecord[];
  readonly full: boolean;
}

export type ReferenceList = { readonly identifier: NodeRecord }[];

type Bindings = Map<string, EffectBinding>;

const MODULE_MEMBER_MESSAGES: ReadonlyMap<string, string> = new Map([
  ['ManagedRuntime', 'fallbackManagedRuntime'],
]);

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
  referenceList: ReferenceList,
): DeadDeclaration | undefined {
  const specifiers = specifiersOf(statement);
  const dead: NodeRecord[] = [];
  for (const specifier of specifiers) {
    const references = declaredVariablesAt(sourceCode, specifier).flatMap(
      (variable) => variable.references,
    );
    const bareAndDead = references.length === 0 && isBareImport(specifier, source);
    const finding = bareAndDead ? undefined : shapeFinding(specifier, source);
    if (finding !== undefined) {
      findings.push(finding);
      continue;
    }
    if (references.length === 0) dead.push(specifier);
    for (const reference of references) {
      if (!isHostNode(reference.identifier)) continue;
      referenceList.push({ identifier: asRecord(reference.identifier) });
    }
  }
  if (dead.length === 0) return undefined;
  return { declaration: statement, specifiers, dead, full: dead.length === specifiers.length };
}

export function scanDeclarations(
  sourceCode: SourceCode,
  body: readonly NodeRecord[],
  findings: Finding[],
  referenceList: ReferenceList,
): DeadDeclaration[] {
  const deadDeclarations: DeadDeclaration[] = [];
  for (const statement of body) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    const source = stringValue(statement['source']);
    if (isTelemetrySource(source)) {
      telemetryReferences(sourceCode, statement, referenceList);
      continue;
    }
    if (!isEffectSource(source)) continue;
    const dead = scanDeclaration(sourceCode, statement, source, findings, referenceList);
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

export function scanUnresolved(
  sourceCode: SourceCode,
  bindings: Bindings,
  findings: Finding[],
  referenceList: ReferenceList,
): Map<string, NodeRecord> {
  const through: readonly Reference[] = sourceCode.scopeManager.globalScope?.through ?? [];
  const firstUse = new Map<string, NodeRecord>();
  for (const reference of through) {
    if (!isHostNode(reference.identifier)) continue;
    const identifier = asRecord(reference.identifier);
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
      referenceList.push({ identifier });
    } else if (bindings.has(name)) {
      referenceList.push({ identifier });
    }
  }
  return firstUse;
}

function memberMessage(module: string, member: string, entry: MappingEntry | undefined): string {
  if (telemetryReplacement(module, member) !== undefined) return 'fallbackTelemetry';
  const own = entry === undefined ? MODULE_MEMBER_MESSAGES.get(module) : undefined;
  return own ?? 'fallbackMember';
}

function manualData(
  use: { readonly module: string; readonly member: string },
  anchor: GuideAnchor,
): Record<string, string> {
  const api = `${use.module}.${use.member}`;
  const replacement = telemetryReplacement(use.module, use.member);
  return replacement === undefined ? { api, anchor } : { api, replacement };
}

export function scanManualMembers(
  referenceList: ReferenceList,
  bindings: Bindings,
  findings: Finding[],
): void {
  for (const { identifier } of referenceList) {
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
      messageId: memberMessage(use.module, use.member, entry),
      data: manualData(use, anchor),
    });
  }
}
