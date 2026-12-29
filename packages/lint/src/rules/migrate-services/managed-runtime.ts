import { emittedName } from '../../kit/emitted-names.ts';
import type { SourceCode } from '@oxlint/plugins';
import {
  declaratorsOf,
  identifierName,
  isRecord,
  nodesOf,
  parentOf,
  rangeOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { unwrapped } from '../../kit/local-binding.ts';
import { scopeAt, visibleVariable } from '../../kit/node-guards.ts';
import { WIRE_OPTIONS } from '../../kit/wire-options.ts';
import { clockRuntimePlan } from './clock-runtime.ts';
import type { ClockRuntimePlan } from './clock-runtime.ts';
import { spanningReplacement } from './edits.ts';
import type { Edit } from './edits.ts';
import { NO_PLAIN_DEPS, WIRE_NAME } from './layers.ts';
import type { Bindings, PlainDeps } from './layers.ts';
import { layerValueText } from './layer-maps.ts';
import { isRelativeImport } from './run-wrapper-errors.ts';
import {
  factoryConsumers,
  heldId,
  isReturnedValue,
  isSoleDeclaration,
  referencesOf,
} from './runtime-factory.ts';
import { directMemberFindings, slotOf } from './runtime-member.ts';
import type { RuntimeFinding, ValueSlot } from './runtime-member.ts';
import { programOf, runtimeUseEdits } from './runtime-uses.ts';
import type { RuntimeFile, RuntimeUses } from './runtime-uses.ts';

interface RuntimeFix {
  readonly range: readonly [number, number];
  readonly text: string;
}

export interface RuntimeRewrite {
  readonly fix: RuntimeFix | undefined;
  readonly findings: readonly RuntimeFinding[];
  readonly blocked: boolean;
}

const NOT_REWRITTEN: RuntimeRewrite = Object.freeze({
  fix: undefined,
  findings: Object.freeze([]),
  blocked: true,
});

const UNMAPPED_APIS: ReadonlySet<string> = new Set([
  'ManagedRuntime.runSync',
  'ManagedRuntime.runSyncExit',
  'ManagedRuntime.runFork',
  'ManagedRuntime.runCallback',
]);

const RUN_METHODS: readonly string[] = Object.freeze(['runPromise', 'runPromiseExit']);

function managedLayerText(
  sourceCode: SourceCode,
  make: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps,
): string | undefined {
  const makeArgs = nodesOf(make['arguments']);
  const layer = makeArgs[0];
  return layer === undefined || layer['type'] === 'SpreadElement' || makeArgs.length !== 1
    ? undefined
    : layerValueText(sourceCode, layer, bindings, plain);
}

function rewriteOf(
  source: string,
  leading: readonly Edit[] | undefined,
  uses: RuntimeUses,
): RuntimeRewrite {
  const fix =
    leading === undefined || uses.blocked || uses.findings.length > 0
      ? undefined
      : spanningReplacement(source, [...leading, ...uses.edits]);
  return { fix, findings: uses.findings, blocked: leading === undefined || uses.blocked };
}

function returnedFindings(
  file: RuntimeFile,
  program: NodeRecord,
  id: NodeRecord,
  visited: Set<NodeRecord>,
): readonly RuntimeFinding[] {
  if (visited.has(id)) return [];
  visited.add(id);
  const { sourceCode } = file;
  return referencesOf(sourceCode, parentOf(id) ?? id, id).flatMap((reference) => {
    const slot = slotOf(reference);
    if (!isReturnedValue(slot.node)) return [];
    const returned = factoryConsumers(sourceCode, slot);
    return [
      ...returned.findings,
      ...returned.holders.flatMap((holder) => {
        const name = identifierName(holder) ?? '';
        const uses = runtimeUseEdits(file, program, name, new Set([holder]));
        return [...uses.findings, ...returnedFindings(file, program, holder, visited)];
      }),
    ];
  });
}

function usesOf(
  file: RuntimeFile,
  program: NodeRecord,
  id: NodeRecord,
  clockOptions?: string,
): RuntimeUses {
  const uses = runtimeUseEdits(
    file,
    program,
    identifierName(id) ?? '',
    new Set([id]),
    clockOptions,
  );
  return {
    ...uses,
    findings: [...uses.findings, ...returnedFindings(file, program, id, new Set())],
  };
}

function heldRuntimeFix(
  file: RuntimeFile,
  program: NodeRecord,
  slot: ValueSlot,
  wireEdit: Edit | undefined,
): RuntimeRewrite {
  const { holders, findings, blocked } = factoryConsumers(file.sourceCode, slot);
  const uses = holders.map((id) => usesOf(file, program, id));
  const leading = wireEdit === undefined ? undefined : [wireEdit];
  return rewriteOf(file.sourceCode.text, leading, {
    edits: uses.flatMap((use) => use.edits),
    findings: [...findings, ...uses.flatMap((use) => use.findings)],
    blocked: blocked || uses.some((use) => use.blocked || use.findings.length > 0),
  });
}

function hasUses({ blocked, edits, findings }: RuntimeUses): boolean {
  return blocked || edits.length > 0 || findings.length > 0;
}

function declaredRuntimeFix(
  file: RuntimeFile,
  program: NodeRecord,
  slot: ValueSlot,
  wireEdit: Edit | undefined,
  clock?: ClockRuntimePlan,
): RuntimeRewrite {
  const id = heldId(slot.node);
  const name = identifierName(id);
  if (id === undefined || name === undefined) return NOT_REWRITTEN;
  const used = usesOf(file, program, id, clock?.name);
  const isJoint = isSoleDeclaration(id) && !(slot.branched && hasUses(used));
  const leading =
    wireEdit === undefined || !isJoint
      ? undefined
      : [wireEdit, ...(clock === undefined ? [] : [clock.edit])];
  return rewriteOf(file.sourceCode.text, leading, used);
}

function wireEditOf(file: RuntimeFile, make: NodeRecord, plain: PlainDeps): Edit | undefined {
  const { sourceCode, bindings } = file;
  const layerText = managedLayerText(sourceCode, make, bindings, plain);
  return layerText === undefined
    ? undefined
    : {
        range: rangeOf(make),
        text: `${emittedName(sourceCode, WIRE_NAME)}(${layerText}, ${WIRE_OPTIONS})`,
      };
}

export function managedRuntimeFix(
  file: RuntimeFile,
  make: NodeRecord,
  plain: PlainDeps = NO_PLAIN_DEPS,
  clockExports: ReadonlySet<string> = new Set(),
): RuntimeRewrite {
  const { sourceCode } = file;
  const slot = slotOf(make);
  const holder = parentOf(slot.node)?.['type'];
  const wireEdit = wireEditOf(file, make, plain);
  const program = programOf(make);
  if (program === undefined) return NOT_REWRITTEN;
  if (holder === 'MemberExpression') {
    return { ...NOT_REWRITTEN, findings: directMemberFindings(make) };
  }
  if (holder !== 'VariableDeclarator' && heldId(slot.node) === undefined) {
    return heldRuntimeFix(file, program, slot, wireEdit);
  }
  return declaredRuntimeFix(
    file,
    program,
    slot,
    wireEdit,
    clockRuntimePlan(sourceCode, make, clockExports),
  );
}

function declaredRuntime(
  init: NodeRecord,
): { readonly id: unknown; readonly name: string } | undefined {
  const declarator = parentOf(init);
  const declaration = declarator === undefined ? undefined : parentOf(declarator);
  const name = identifierName(declarator?.['id']);
  if (
    declarator?.['type'] !== 'VariableDeclarator' ||
    declarator['init'] !== init ||
    declaration?.['type'] !== 'VariableDeclaration' ||
    declaratorsOf(declaration).length !== 1 ||
    name === undefined
  ) {
    return undefined;
  }
  return { id: declarator['id'], name };
}

function importsRelative(sourceCode: SourceCode, factory: NodeRecord): boolean {
  const name = identifierName(factory);
  if (name === undefined) return false;
  const definition = visibleVariable(scopeAt(sourceCode, factory), name)?.defs[0];
  return definition?.type === 'ImportBinding' && isRelativeImport(definition.parent);
}

function plainMemberOf(object: NodeRecord): NodeRecord | undefined {
  const member = parentOf(object);
  return member?.['type'] === 'MemberExpression' &&
    member['object'] === object &&
    member['computed'] !== true
    ? member
    : undefined;
}

function methodCalls(
  references: readonly NodeRecord[],
  methods: readonly string[],
): readonly NodeRecord[] {
  return references.flatMap((node) => {
    const member = plainMemberOf(node);
    const call = member === undefined ? undefined : parentOf(member);
    if (member === undefined || call?.['type'] !== 'CallExpression') return [];
    if (call['callee'] !== member) return [];
    return methods.includes(identifierName(member['property']) ?? '') ? [call] : [];
  });
}

function firstRunCall(references: readonly NodeRecord[]): NodeRecord | undefined {
  const disposed = methodCalls(references, ['dispose']).length > 0;
  return disposed ? methodCalls(references, RUN_METHODS)[0] : undefined;
}

function isRuntimeUseMember(member: NodeRecord, receiver: NodeRecord): boolean {
  const method = identifierName(member['property']);
  return (
    member['type'] === 'MemberExpression' &&
    unwrapped(member['object']) === unwrapped(receiver) &&
    (RUN_METHODS.includes(method ?? '') || method === 'dispose')
  );
}

function isOptionalRuntimeMember(member: NodeRecord): boolean {
  const call = parentOf(member);
  return (
    member['optional'] === true ||
    (call?.['type'] === 'CallExpression' && call['callee'] === member && call['optional'] === true)
  );
}

function isOptionalRuntimeReference(reference: NodeRecord): boolean {
  let node = reference;
  for (let parent = parentOf(node); parent !== undefined; parent = parentOf(node)) {
    if (unwrapped(parent) === unwrapped(node)) {
      node = parent;
      continue;
    }
    return isRuntimeUseMember(parent, node) && isOptionalRuntimeMember(parent);
  }
  return false;
}

function hasOptionalRuntimeUse(references: readonly NodeRecord[]): boolean {
  return references.some(isOptionalRuntimeReference);
}

interface ImportedRuntimeContext {
  readonly declared: { readonly id: unknown; readonly name: string };
  readonly program: NodeRecord;
  readonly id: NodeRecord;
  readonly references: readonly NodeRecord[];
}

function importedRuntimeContext(
  file: RuntimeFile,
  init: NodeRecord,
): ImportedRuntimeContext | undefined {
  const { sourceCode } = file;
  const declared = declaredRuntime(init);
  const factory = init['callee'];
  const program = programOf(init);
  const id = heldId(init);
  if (
    program === undefined ||
    declared === undefined ||
    id === undefined ||
    !isRecord(factory) ||
    !importsRelative(sourceCode, factory)
  ) {
    return undefined;
  }
  return {
    declared,
    program,
    id,
    references: referencesOf(sourceCode, parentOf(init) ?? init, id),
  };
}

function isProvenFinding(finding: RuntimeFinding): boolean {
  return finding.messageId === 'fallbackExitUsage' || UNMAPPED_APIS.has(finding.data['api'] ?? '');
}

export function importedRuntimeFix(
  file: RuntimeFile,
  init: NodeRecord,
): (RuntimeRewrite & { readonly node: NodeRecord }) | undefined {
  const { sourceCode } = file;
  const context = importedRuntimeContext(file, init);
  if (context === undefined) return undefined;
  const { declared, program, references } = context;
  if (hasOptionalRuntimeUse(references)) return undefined;
  const call = firstRunCall(references);
  if (call === undefined) return undefined;
  const uses = runtimeUseEdits(file, program, declared.name, new Set([declared.id]));
  const rewrite = rewriteOf(sourceCode.text, [], uses);
  const findings = rewrite.findings.filter(isProvenFinding);
  return rewrite.fix === undefined && findings.length === 0
    ? undefined
    : { ...rewrite, findings, node: call };
}
