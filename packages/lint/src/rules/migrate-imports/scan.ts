import type { Context, Reference, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isHostNode, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { isReportedPipe } from '../migrate-pipe.ts';
import { BARE_IMPORT_MODULES, fateOf, lookup } from '../../mapping.ts';
import type { GuideAnchor, MappingEntry } from '../../mapping/entry-types.ts';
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
import { isMigratedByCall } from './bare-calls.ts';
import { declaredVariablesAt } from '../../kit/node-guards.ts';
import { areaFindings, isAreaSource } from './areas.ts';
import { planGate } from '../migrate-concurrency/gate.ts';
import { isLatchMaker } from '../migrate-concurrency/gate-bindings.ts';
import {
  isTelemetrySource,
  telemetryModuleFindings,
  telemetryReferences,
  telemetryReplacement,
} from './telemetry.ts';

export interface DeadDeclaration {
  readonly declaration: NodeRecord;
  readonly specifiers: readonly NodeRecord[];
  readonly dead: readonly NodeRecord[];
  readonly full: boolean;
}

export type ReferenceIDs = { readonly identifier: NodeRecord }[];

type Bindings = Map<string, EffectBinding>;

const MODULE_MEMBER_MESSAGES: ReadonlyMap<string, string> = new Map([
  ['ManagedRuntime', 'fallbackManagedRuntime'],
]);

const READ_BY_GENERATOR: ReadonlySet<string> = new Set([
  'Clock.currentTimeMillis',
  'Random.next',
  'Random.nextBoolean',
  'Random.nextInt',
]);

const REWRITTEN_WITHOUT_CALL: ReadonlySet<string> = new Set([
  ...READ_BY_GENERATOR,
  'Duration.zero',
  'Schema.String',
  'Option.some',
  'Option.none',
  'Option.isSome',
  'Option.isNone',
  'Option.match',
  'Option.getOrElse',
  'Option.fromNullishOr',
  'Option.fromUndefinedOr',
  'Option.fromNullOr',
  'Option.getOrUndefined',
  'Option.getOrNull',
]);

const REWRITTEN_AS_SUPERCLASS: ReadonlySet<string> = new Set(['Data.Error', 'Data.Class']);

const TYPE_POSITION_PARENTS: ReadonlySet<string> = new Set([
  'TSTypeQuery',
  'TSTypeReference',
  'TSInterfaceHeritage',
  'TSClassImplements',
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
  referenceIDs: ReferenceIDs,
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
      referenceIDs.push({ identifier: asRecord(reference.identifier) });
    }
  }
  if (dead.length === 0) return undefined;
  return { declaration: statement, specifiers, dead, full: dead.length === specifiers.length };
}

export function scanDeclarations(
  sourceCode: SourceCode,
  body: readonly NodeRecord[],
  findings: Finding[],
  referenceIDs: ReferenceIDs,
): DeadDeclaration[] {
  const deadDeclarations: DeadDeclaration[] = [];
  for (const statement of body) {
    if (statement['type'] !== 'ImportDeclaration') continue;
    const source = stringValue(statement['source']);
    if (isAreaSource(source)) {
      findings.push(...areaFindings(statement, source));
      continue;
    }
    if (isTelemetrySource(source)) {
      telemetryReferences(sourceCode, statement, referenceIDs);
      continue;
    }
    if (!isEffectSource(source)) continue;
    const dead = scanDeclaration(sourceCode, statement, source, findings, referenceIDs);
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
    (knownFor(name)?.name !== 'gate' &&
      (knownFor(name) !== undefined || GENERATED_BY_NAME.has(name)) &&
      !isNamespaceUse(identifier, name))
  );
}

export function scanUnresolved(
  sourceCode: SourceCode,
  bindings: Bindings,
  findings: Finding[],
  referenceIDs: ReferenceIDs,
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
      referenceIDs.push({ identifier });
    } else if (bindings.has(name)) {
      referenceIDs.push({ identifier });
    }
  }
  return firstUse;
}

export function reserveGate(
  sourceCode: SourceCode,
  referenceIDs: ReferenceIDs,
  bindings: Bindings,
  firstUse: Map<string, NodeRecord>,
): void {
  for (const { identifier } of referenceIDs) {
    if (!reservesGate(sourceCode, identifier, bindings)) continue;
    recordFirstUse(firstUse, 'gate', identifier);
    return;
  }
}

function reservesGate(sourceCode: SourceCode, identifier: NodeRecord, bindings: Bindings): boolean {
  const use = useAt(identifier, bindings);
  if (use?.module !== 'Latch' && use?.module !== 'Effect') return false;
  const parent = makerCallOf(use.node);
  if (parent === undefined) return false;
  if (!isLatchMaker(parent, bindings)) return false;
  const plan = planGate({ sourceCode, bindings }, parent);
  return plan?.kind === 'auto' || plan?.kind === 'pending-import';
}

function makerCallOf(node: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(node);
  return parent?.['type'] === 'CallExpression' && parent['callee'] === node ? parent : undefined;
}

function memberMessage(
  module: string,
  member: string,
  entry: MappingEntry | undefined,
  node: NodeRecord,
): string {
  if (telemetryReplacement(module, member) !== undefined) return 'fallbackTelemetry';
  if (entry !== undefined) {
    return isMigratedByCall(entry, node) ? 'fallbackBareMember' : 'fallbackMember';
  }
  const own = MODULE_MEMBER_MESSAGES.get(module);
  if (own !== undefined) return own;
  return fateOf(module) === undefined ? 'fallbackMember' : 'fallbackMemberWithReplacement';
}

function replacementOf(module: string, member: string): string {
  return telemetryReplacement(module, member) ?? fateOf(module)?.target ?? '';
}

function isRewrittenWithoutCall(node: NodeRecord, key: string, bindings: Bindings): boolean {
  if (!REWRITTEN_WITHOUT_CALL.has(key)) return false;
  if (READ_BY_GENERATOR.has(key) && isInsideEffectGenerator(asNode(node), bindings)) {
    return parentOf(node)?.['type'] === 'YieldExpression';
  }
  return node['type'] === 'MemberExpression';
}

function isTypeOnlyExport(parent: NodeRecord): boolean {
  if (parent['type'] !== 'ExportSpecifier') return false;
  return parent['exportKind'] === 'type' || parentOf(parent)?.['exportKind'] === 'type';
}

function isTypePosition(node: NodeRecord, parent: NodeRecord): boolean {
  const owner = parentOf(parent);
  const nested = parent['type'] === 'MemberExpression' && parent['object'] === node;
  if (nested && owner !== undefined) return isTypePosition(parent, owner);
  return (
    node['type'] === 'TSQualifiedName' ||
    parent['type'] === 'TSQualifiedName' ||
    TYPE_POSITION_PARENTS.has(String(parent['type'])) ||
    isTypeOnlyExport(parent)
  );
}

function isBareValueUse(
  context: Context,
  node: NodeRecord,
  key: string,
  bindings: Bindings,
): boolean {
  if (isRewrittenWithoutCall(node, key, bindings)) return false;
  const parent = parentOf(node);
  if (parent === undefined || isTypePosition(node, parent)) return false;
  if (parent['superClass'] === node && REWRITTEN_AS_SUPERCLASS.has(key)) return false;
  if (parent['type'] !== 'CallExpression') return true;
  if (parent['callee'] === node) return false;
  return !isReportedPipe(context, parent);
}

function isLeftToOwner(
  context: Context,
  entry: MappingEntry | undefined,
  node: NodeRecord,
  bindings: Bindings,
): boolean {
  if (entry === undefined || entry.fix === 'manual' || entry.rule === 'migrate-imports') {
    return false;
  }
  if (entry.fix !== 'auto' || entry.kind !== 'value') return true;
  return !isBareValueUse(context, node, entry.key, bindings);
}

export function scanManualMembers(
  context: Context,
  referenceIDs: ReferenceIDs,
  bindings: Bindings,
  findings: Finding[],
): void {
  for (const { identifier } of referenceIDs) {
    const use = useAt(identifier, bindings);
    if (use === undefined) {
      findings.push(...telemetryModuleFindings(identifier, bindings));
      continue;
    }
    const entry = lookup(use.module, use.member);
    if (isLeftToOwner(context, entry, use.node, bindings)) continue;
    const fate = fateOf(use.module);
    const anchor: GuideAnchor = entry?.anchor ?? fate?.anchor ?? 'not-yet-covered';
    findings.push({
      node: asNode(use.node),
      position: rangeOf(use.node)[0],
      messageId: memberMessage(use.module, use.member, entry, use.node),
      data: {
        api: `${use.module}.${use.member}`,
        anchor,
        module: use.module,
        replacement: replacementOf(use.module, use.member),
      },
    });
  }
}
