import { enclosingFunction } from '../../kit/core-ops.ts';
import { emittedName } from '../../kit/emitted-names.ts';
import type { SourceCode } from '@oxlint/plugins';
import { identifierName, isRecord, parentOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { WIRE_OPTIONS } from '../../kit/wire-options.ts';
import { clockRuntimePlan } from './clock-runtime.ts';
import type { ClockRuntimePlan } from './clock-runtime.ts';
import { descendantsOf, spanningReplacement } from './edits.ts';
import type { Edit } from './edits.ts';
import { NO_PLAIN_DEPS, WIRE_NAME } from './layers.ts';
import type { Bindings, PlainDeps } from './layers.ts';
import { layerValueText } from './layer-maps.ts';
import { programOf, runtimeUseEdits } from './runtime-uses.ts';

type RuntimeFix = { readonly range: readonly [number, number]; readonly text: string };

function managedLayerText(
  sourceCode: SourceCode,
  make: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps,
): string | undefined {
  const makeArgs = make['arguments'] as readonly NodeRecord[];
  const layer = makeArgs[0];
  return layer === undefined || layer['type'] === 'SpreadElement' || makeArgs.length !== 1
    ? undefined
    : layerValueText(sourceCode, layer, bindings, plain);
}

function heldRuntimeFix(
  sourceCode: SourceCode,
  filename: string,
  program: NodeRecord,
  make: NodeRecord,
  wireEdit: Edit,
): RuntimeFix | undefined {
  const holders = factoryConsumers(program, make);
  if (holders.length === 0) return { range: rangeOf(make), text: wireEdit.text };
  const edits: Edit[] = [wireEdit];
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
    const used = runtimeUseEdits(sourceCode, filename, program, holderName, own);
    if (used !== undefined) edits.push(...used);
  }
  return spanningReplacement(sourceCode.text, edits);
}

function declaredRuntimeFix(
  sourceCode: SourceCode,
  filename: string,
  program: NodeRecord,
  declarator: NodeRecord,
  wireEdit: Edit,
  clock?: ClockRuntimePlan,
): RuntimeFix | undefined {
  const declaration = parentOf(declarator);
  const name = identifierName(declarator['id']);
  if (
    declaration?.['type'] !== 'VariableDeclaration' ||
    (declaration['declarations'] as readonly unknown[]).length !== 1 ||
    name === undefined
  ) {
    return undefined;
  }
  const used = runtimeUseEdits(
    sourceCode,
    filename,
    program,
    name,
    new Set([declarator['id']]),
    clock?.name,
  );
  return used === undefined
    ? undefined
    : spanningReplacement(sourceCode.text, [
        wireEdit,
        ...(clock === undefined ? [] : [clock.edit]),
        ...used,
      ]);
}

export function managedRuntimeFix(
  sourceCode: SourceCode,
  filename: string,
  make: NodeRecord,
  bindings: Bindings,
  plain: PlainDeps = NO_PLAIN_DEPS,
  clockExports: ReadonlySet<string> = new Set(),
): RuntimeFix | undefined {
  const declarator = parentOf(make);
  const layerText = managedLayerText(sourceCode, make, bindings, plain);
  if (layerText === undefined) return undefined;
  const wireEdit: Edit = {
    range: rangeOf(make),
    text: `${emittedName(sourceCode, WIRE_NAME)}(${layerText}, ${WIRE_OPTIONS})`,
  };
  const program = programOf(make);
  if (program === undefined) return undefined;
  if (declarator?.['type'] !== 'VariableDeclarator' || declarator['init'] !== make) {
    return heldRuntimeFix(sourceCode, filename, program, make, wireEdit);
  }
  return declaredRuntimeFix(
    sourceCode,
    filename,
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
    (declaration['declarations'] as readonly unknown[]).length !== 1 ||
    name === undefined
  ) {
    return undefined;
  }
  return { id: declarator['id'], name };
}

function importsRelative(program: NodeRecord, factory: string): boolean {
  return (program['body'] as readonly NodeRecord[]).some((statement) => {
    const source = statement['source'];
    return (
      statement['type'] === 'ImportDeclaration' &&
      isRecord(source) &&
      typeof source['value'] === 'string' &&
      source['value'].startsWith('.') &&
      (statement['specifiers'] as readonly NodeRecord[]).some(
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
  const first = methodCalls(program, name, 'runPromise')[0];
  const call = first === undefined ? undefined : parentOf(parentOf(first) ?? first);
  if (call === undefined || call['type'] !== 'CallExpression') return undefined;
  return methodCalls(program, name, 'dispose').length === 0 ? undefined : call;
}

export function importedRuntimeFix(
  sourceCode: SourceCode,
  filename: string,
  init: NodeRecord,
): (RuntimeFix & { readonly node: NodeRecord }) | undefined {
  const declared = declaredRuntime(init);
  const factory = identifierName(init['callee']);
  const program = programOf(init);
  if (program === undefined || declared === undefined || factory === undefined) return undefined;
  if (!importsRelative(program, factory)) return undefined;
  const call = firstRunCall(program, declared.name);
  if (call === undefined) return undefined;
  const edits = runtimeUseEdits(
    sourceCode,
    filename,
    program,
    declared.name,
    new Set([declared.id]),
  );
  const spanned = edits === undefined ? undefined : spanningReplacement(sourceCode.text, edits);
  return spanned === undefined ? undefined : { node: call, ...spanned };
}

function factoryConsumers(program: NodeRecord, make: NodeRecord): readonly NodeRecord[] {
  const fn = enclosingFunction(make);
  if (fn === undefined) return [];
  const returned = fn['body'] === make || isSoleReturn(fn, make);
  if (!returned) return [];
  const holder = parentOf(fn);
  const fnName =
    fn['type'] === 'FunctionDeclaration'
      ? identifierName(fn['id'])
      : holder?.['type'] === 'VariableDeclarator' && holder['init'] === fn
        ? identifierName(holder['id'])
        : undefined;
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
      (parent['declarations'] as readonly unknown[]).length === 1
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
