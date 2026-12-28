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
import { WIRE_OPTIONS } from '../../kit/wire-options.ts';
import { clockRuntimePlan } from './clock-runtime.ts';
import type { ClockRuntimePlan } from './clock-runtime.ts';
import { descendantsOf, enclosingFunction, spanningReplacement } from './edits.ts';
import type { Edit } from './edits.ts';
import { NO_PLAIN_DEPS, WIRE_NAME } from './layers.ts';
import type { Bindings, PlainDeps } from './layers.ts';
import { layerValueText } from './layer-maps.ts';
import { programOf, runtimeUseEdits } from './runtime-uses.ts';
import type { RuntimeFile, RuntimeFinding, RuntimeUses } from './runtime-uses.ts';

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

function heldRuntimeFix(
  file: RuntimeFile,
  program: NodeRecord,
  make: NodeRecord,
  wireEdit: Edit | undefined,
): RuntimeRewrite {
  const holders = factoryConsumers(program, make);
  if (holders.length === 0) {
    const fix = wireEdit === undefined ? undefined : { range: rangeOf(make), text: wireEdit.text };
    return { fix, findings: [], blocked: wireEdit === undefined };
  }
  const edits: Edit[] = [];
  const findings: RuntimeFinding[] = [];
  const handled = new Set<string>();
  for (const holder of holders) {
    const holderName = identifierName(holder['id']);
    if (holderName === undefined || handled.has(holderName)) continue;
    handled.add(holderName);
    const own = new Set(
      holders
        .filter((candidate) => identifierName(candidate['id']) === holderName)
        .map((candidate) => candidate['id']),
    );
    const used = runtimeUseEdits(file, program, holderName, own);
    findings.push(...used.findings);
    if (!used.blocked) edits.push(...used.edits);
  }
  const leading = wireEdit === undefined ? undefined : [wireEdit];
  return rewriteOf(file.sourceCode.text, leading, { edits, findings, blocked: false });
}

function declaredRuntimeFix(
  file: RuntimeFile,
  program: NodeRecord,
  declarator: NodeRecord,
  wireEdit: Edit | undefined,
  clock?: ClockRuntimePlan,
): RuntimeRewrite {
  const declaration = parentOf(declarator);
  const name = identifierName(declarator['id']);
  if (
    declaration?.['type'] !== 'VariableDeclaration' ||
    declaratorsOf(declaration).length !== 1 ||
    name === undefined
  ) {
    return NOT_REWRITTEN;
  }
  const used = runtimeUseEdits(file, program, name, new Set([declarator['id']]), clock?.name);
  const leading =
    wireEdit === undefined ? undefined : [wireEdit, ...(clock === undefined ? [] : [clock.edit])];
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
  const declarator = parentOf(make);
  const wireEdit = wireEditOf(file, make, plain);
  const program = programOf(make);
  if (program === undefined) return NOT_REWRITTEN;
  if (declarator?.['type'] !== 'VariableDeclarator' || declarator['init'] !== make) {
    return heldRuntimeFix(file, program, make, wireEdit);
  }
  return declaredRuntimeFix(
    file,
    program,
    declarator,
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

function importsRelative(program: NodeRecord, factory: string): boolean {
  return nodesOf(program['body']).some((statement) => {
    const source = statement['source'];
    return (
      statement['type'] === 'ImportDeclaration' &&
      isRecord(source) &&
      typeof source['value'] === 'string' &&
      source['value'].startsWith('.') &&
      nodesOf(statement['specifiers']).some(
        (specifier) => identifierName(specifier['local']) === factory,
      )
    );
  });
}

function methodCalls(program: NodeRecord, name: string, method: string): readonly NodeRecord[] {
  return descendantsOf(program).filter((node) => {
    const parent = parentOf(node);
    return (
      identifierName(node) === name &&
      parent?.['type'] === 'MemberExpression' &&
      parent['object'] === node &&
      identifierName(parent['property']) === method
    );
  });
}

function firstRunCall(program: NodeRecord, name: string): NodeRecord | undefined {
  const first = RUN_METHODS.flatMap((method) => methodCalls(program, name, method)).toSorted(
    (left, right) => rangeOf(left)[0] - rangeOf(right)[0],
  )[0];
  const call = first === undefined ? undefined : parentOf(parentOf(first) ?? first);
  if (call?.['type'] !== 'CallExpression') return undefined;
  return methodCalls(program, name, 'dispose').length === 0 ? undefined : call;
}

function isProvenFinding(finding: RuntimeFinding): boolean {
  return finding.messageId === 'fallbackExitUsage' || UNMAPPED_APIS.has(finding.data['api'] ?? '');
}

export function importedRuntimeFix(
  file: RuntimeFile,
  init: NodeRecord,
): (RuntimeRewrite & { readonly node: NodeRecord }) | undefined {
  const { sourceCode } = file;
  const declared = declaredRuntime(init);
  const factory = identifierName(init['callee']);
  const program = programOf(init);
  if (program === undefined || declared === undefined || factory === undefined) return undefined;
  if (!importsRelative(program, factory)) return undefined;
  const call = firstRunCall(program, declared.name);
  if (call === undefined) return undefined;
  const uses = runtimeUseEdits(file, program, declared.name, new Set([declared.id]));
  const rewrite = rewriteOf(sourceCode.text, [], uses);
  const findings = rewrite.findings.filter(isProvenFinding);
  return rewrite.fix === undefined && findings.length === 0
    ? undefined
    : { ...rewrite, findings, node: call };
}

function factoryConsumers(program: NodeRecord, make: NodeRecord): readonly NodeRecord[] {
  const fn = enclosingFunction(make);
  if (fn === undefined) return [];
  const returned = fn['body'] === make || isSoleReturn(fn, make);
  if (!returned) return [];
  const holder = parentOf(fn);
  const held =
    holder?.['type'] === 'VariableDeclarator' && holder['init'] === fn
      ? identifierName(holder['id'])
      : undefined;
  const fnName = fn['type'] === 'FunctionDeclaration' ? identifierName(fn['id']) : held;
  if (fnName === undefined) return [];
  return descendantsOf(program).filter((node) => {
    const init = node['init'];
    if (node['type'] !== 'VariableDeclarator' || !isRecord(init)) return false;
    const callee = init['callee'];
    const parent = parentOf(node);
    return (
      init['type'] === 'CallExpression' &&
      identifierName(callee) === fnName &&
      identifierName(node['id']) !== undefined &&
      parent?.['type'] === 'VariableDeclaration' &&
      declaratorsOf(parent).length === 1
    );
  });
}

function isSoleReturn(fn: NodeRecord, make: NodeRecord): boolean {
  const body = fn['body'];
  if (!isRecord(body) || body['type'] !== 'BlockStatement') return false;
  const returns = descendantsOf(body).filter(
    (node) => node['type'] === 'ReturnStatement' && enclosingFunction(node) === fn,
  );
  return returns.length === 1 && returns[0]?.['argument'] === make;
}
