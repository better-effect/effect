import type { Context, Reference, SourceCode } from '@oxlint/plugins';
import {
  asNode,
  asRecord,
  isHostNode,
  isRecord,
  nameOrValueOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { isInsideEffectGenerator } from '../../kit/effect-bindings.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';
import { isReportedPipe } from '../migrate-pipe.ts';
import { isLayerListProvide } from '../migrate-run/layer-list.ts';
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
import {
  isLatchMaker,
  makerOwnsCall,
  unwrapGateValue,
} from '../migrate-concurrency/gate-bindings.ts';
import { isSemaphoreMaker } from '../migrate-concurrency/semaphore-follow.ts';
import { ownsSemaphoreUse, planSemaphore } from '../migrate-concurrency/semaphore.ts';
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
const MEMBER_CALL_WRAPPERS: ReadonlySet<string> = new Set([
  'TSNonNullExpression',
  'TSAsExpression',
  'TSSatisfiesExpression',
]);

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
  const known = knownFor(name)?.name;
  return (
    isZodNamespaceUse(identifier, name) ||
    (known !== 'gate' &&
      known !== 'semaphore' &&
      (known !== undefined || GENERATED_BY_NAME.has(name)) &&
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
    const local = reservesGate(sourceCode, identifier, bindings);
    if (local === undefined) continue;
    recordFirstUse(firstUse, local, identifier);
    return;
  }
}

function isConcurrencyModule(moduleName: string): boolean {
  return moduleName === 'Latch' || moduleName === 'Effect' || moduleName === 'Semaphore';
}

function pendingImportLocal(
  plan:
    | {
        readonly kind: string;
        readonly local?: string;
      }
    | undefined,
): string | undefined {
  if (plan === undefined || plan.kind !== 'pending-import') return undefined;
  return plan.local;
}

function reservesGate(
  sourceCode: SourceCode,
  identifier: NodeRecord,
  bindings: Bindings,
): string | undefined {
  const use = useAt(identifier, bindings);
  if (use === undefined || !isConcurrencyModule(use.module)) return undefined;
  const parent = makerCallOf(use.node);
  if (parent === undefined) return undefined;
  if (isLatchMaker(parent, bindings)) {
    return pendingImportLocal(planGate({ sourceCode, bindings }, parent));
  }
  if (!isSemaphoreMaker(parent, bindings)) return undefined;
  return pendingImportLocal(planSemaphore({ sourceCode, bindings }, parent));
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

function isLatchEntry(entry: MappingEntry | undefined): boolean {
  if (entry?.rule !== 'migrate-concurrency') return false;
  return (
    entry.module === 'Latch' ||
    entry.module === 'Semaphore' ||
    entry.key === 'Effect.makeLatch' ||
    entry.key === 'Effect.unsafeMakeLatch' ||
    entry.key === 'Effect.makeSemaphore'
  );
}

function isLeftToOwner(
  context: Context,
  entry: MappingEntry | undefined,
  node: NodeRecord,
  bindings: Bindings,
): boolean {
  if (isLatchEntry(entry) && isTypeUse(node)) return false;
  if (isGateCallLeftToOwner(context, node, bindings)) return true;
  if (entry === undefined || entry.fix === 'manual' || entry.rule === 'migrate-imports') {
    return false;
  }
  if (entry.fix !== 'auto' || entry.kind !== 'value') return true;
  return !isBareValueUse(context, node, entry.key, bindings);
}

function isGateCallLeftToOwner(context: Context, node: NodeRecord, bindings: Bindings): boolean {
  if (isTypeUse(node)) return false;
  const call = calledMemberCall(node);
  if (call === undefined) return false;
  const env = { sourceCode: context.sourceCode, bindings };
  return (
    planSemaphore(env, call) !== undefined ||
    ownsSemaphoreUse(call, env) ||
    planGate(env, call) !== undefined ||
    isLatchMaker(call, bindings) ||
    makerOwnsCall(call, env)
  );
}

function calledMemberCall(node: NodeRecord): NodeRecord | undefined {
  let current = node;
  for (;;) {
    const parent = parentOf(current);
    if (parent?.['type'] === 'CallExpression' && parent['callee'] === current) return parent;
    const unwrapped = memberCallBase(parent, current);
    if (unwrapped === undefined) return undefined;
    current = unwrapped;
  }
}

function memberCallBase(
  parent: NodeRecord | undefined,
  current: NodeRecord,
): NodeRecord | undefined {
  if (parent?.['type'] === 'MemberExpression' && parent['object'] === current) return parent;
  return parent !== undefined &&
    MEMBER_CALL_WRAPPERS.has(String(parent['type'])) &&
    parent['expression'] === current
    ? parent
    : undefined;
}

function isTypeUse(node: NodeRecord): boolean {
  const parent = parentOf(node);
  return parent !== undefined && isTypePosition(node, parent);
}

function directModuleUse(
  identifier: NodeRecord,
  bindings: Bindings,
): { readonly module: string; readonly node: NodeRecord } | undefined {
  const binding = bindings.get(String(identifier['name']));
  if (binding === undefined || !isEffectSource(binding.source)) return undefined;
  if (binding.module === 'Latch' || binding.module === 'Semaphore') {
    return directNamedLatchUse(identifier, binding.module);
  }
  return directRootNamespaceLatchUse(identifier, binding.module, binding.shape);
}

function directNamedLatchUse(
  identifier: NodeRecord,
  module: string,
): { readonly module: string; readonly node: NodeRecord } | undefined {
  if (isRepeatedByAssertion(identifier)) return undefined;
  return { module, node: moduleExpression(identifier) };
}

function typeQueryExpression(node: NodeRecord): NodeRecord | undefined {
  const query = parentOf(node);
  const assertion = query === undefined ? undefined : parentOf(query);
  if (query?.['type'] !== 'TSTypeQuery' || assertion?.['typeAnnotation'] !== query) {
    return undefined;
  }
  const asserted = assertion['expression'];
  return isRecord(asserted) ? asserted : undefined;
}

function isRepeatedByAssertion(identifier: NodeRecord): boolean {
  const asserted = typeQueryExpression(identifier);
  if (asserted === undefined) return false;
  const value = unwrapGateValue(asserted);
  return value['type'] === 'Identifier' && value['name'] === identifier['name'];
}

function directRootNamespaceLatchUse(
  identifier: NodeRecord,
  module: string,
  shape: string,
): { readonly module: string; readonly node: NodeRecord } | undefined {
  if (module !== '*' || shape !== 'namespace') return undefined;
  const member = namespaceLatchMember(identifier);
  if (member === undefined || repeatsNamespaceQuery(member, String(identifier['name']))) {
    return undefined;
  }
  const found = syncModuleName(member);
  return found === undefined ? undefined : { module: found, node: member };
}

function isSyncModuleName(name: string | undefined): boolean {
  return name === 'Latch' || name === 'Semaphore';
}

function namespaceLatchMember(identifier: NodeRecord): NodeRecord | undefined {
  const parent = parentOf(identifier);
  if (parent?.['type'] === 'TSQualifiedName' && parent['left'] === identifier) {
    const right = parent['right'];
    return isRecord(right) && isSyncModuleName(nameOrValueOf(right)) ? parent : undefined;
  }
  if (parent?.['type'] !== 'MemberExpression' || parent['object'] !== identifier) return undefined;
  return isStaticLatchProperty(parent) ? parent : undefined;
}

function isStaticLatchProperty(member: NodeRecord): boolean {
  const property = member['property'];
  if (member['computed'] === true) return isSyncModuleName(stringTextOf(property));
  return isSyncModuleName(nameOrValueOf(property));
}

function syncModuleName(member: NodeRecord): string | undefined {
  if (member['type'] === 'TSQualifiedName') {
    const right = member['right'];
    const name = isRecord(right) ? nameOrValueOf(right) : undefined;
    return isSyncModuleName(name) ? name : undefined;
  }
  if (member['type'] !== 'MemberExpression') return undefined;
  const property = member['property'];
  const name = member['computed'] === true ? stringTextOf(property) : nameOrValueOf(property);
  return isSyncModuleName(name) ? name : undefined;
}

function repeatsNamespaceQuery(member: NodeRecord, namespace: string): boolean {
  const asserted = typeQueryExpression(member);
  if (asserted === undefined) return false;
  return sameNamespaceLatch(unwrapGateValue(asserted), namespace, syncModuleName(member));
}

function sameNamespaceLatch(
  value: NodeRecord,
  namespace: string,
  moduleName: string | undefined,
): boolean {
  if (moduleName === undefined) return false;
  const object = value['type'] === 'TSQualifiedName' ? value['left'] : value['object'];
  if (!isRecord(object) || object['type'] !== 'Identifier' || object['name'] !== namespace) {
    return false;
  }
  if (value['type'] === 'TSQualifiedName') {
    const right = value['right'];
    return isRecord(right) && nameOrValueOf(right) === moduleName;
  }
  if (value['type'] !== 'MemberExpression') return false;
  const property = value['property'];
  const found = value['computed'] === true ? stringTextOf(property) : nameOrValueOf(property);
  return found === moduleName;
}

function moduleExpression(identifier: NodeRecord): NodeRecord {
  let current = identifier;
  for (;;) {
    const parent = parentOf(current);
    if (
      parent === undefined ||
      !(
        (parent['type'] === 'TSNonNullExpression' && parent['expression'] === current) ||
        (parent['type'] === 'TSAsExpression' && parent['expression'] === current) ||
        (parent['type'] === 'TSSatisfiesExpression' && parent['expression'] === current)
      )
    )
      return current;
    current = parent;
  }
}

export function scanManualMembers(
  context: Context,
  referenceIDs: ReferenceIDs,
  bindings: Bindings,
  findings: Finding[],
): void {
  for (const { identifier } of referenceIDs)
    scanManualReference(context, identifier, bindings, findings);
}

function scanManualReference(
  context: Context,
  identifier: NodeRecord,
  bindings: Bindings,
  findings: Finding[],
): void {
  const use = useAt(identifier, bindings);
  if (use === undefined) {
    const moduleUse = directModuleUse(identifier, bindings);
    if (moduleUse !== undefined) {
      addModuleFinding(moduleUse, findings);
      return;
    }
    findings.push(...telemetryModuleFindings(identifier, bindings));
    return;
  }
  const call = makerCallOf(use.node);
  if (call !== undefined && isLayerListProvide(context, call, bindings)) return;
  const entry = lookup(use.module, use.member);
  if (isLeftToOwner(context, entry, use.node, bindings)) return;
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

function addModuleFinding(
  moduleUse: { readonly module: string; readonly node: NodeRecord },
  findings: Finding[],
): void {
  const fate = fateOf(moduleUse.module);
  const anchor: GuideAnchor = fate?.anchor ?? 'not-yet-covered';
  findings.push({
    node: asNode(moduleUse.node),
    position: rangeOf(moduleUse.node)[0],
    messageId: memberMessage(moduleUse.module, '', undefined, moduleUse.node),
    data: {
      api: moduleUse.module,
      anchor,
      module: moduleUse.module,
      replacement: replacementOf(moduleUse.module, ''),
    },
  });
}
