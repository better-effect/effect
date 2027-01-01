import type { UndeclaredUse } from '@better-effect/lint/internal';
import type { CallExpression, SourceFile } from 'typescript';
import { isCallExpression, isTypeLiteralNode } from 'typescript';
import { packageSpecifier, styleOfSource } from './import-style.ts';
import { coreCalleeOfFile } from './repair-estree.ts';
import type { FixContext } from './repair-fixes.ts';
import { applyEdits, importEdit, specEdit } from './repair-spec-text.ts';
import type { Addition, OpTarget, TextEdit } from './repair-spec-text.ts';
import { coreTypesIn, moduleNames, typeOfArgument } from './repair-type-names.ts';
import type { SpecReader } from './repair-type-names.ts';

interface OpAdditions {
  readonly target: OpTarget;
  readonly additions: readonly Addition[];
}

function specKindOf(kind: UndeclaredUse['kind']): Addition['kind'] {
  switch (kind) {
    case 'error':
      return 'errors';
    case 'dep':
      return 'deps';
    default:
      return kind satisfies never;
  }
}

function declaredNames(names: readonly string[], file: SourceFile): readonly string[] {
  const known = moduleNames(file);
  const plain = /^[A-Za-z_$][\w$]*$/;
  return names.every((name) => plain.test(name) && known.has(name)) ? names : [];
}

function additionsOf(
  call: CallExpression,
  kind: Addition['kind'],
  uses: readonly UndeclaredUse[],
  reader: SpecReader,
): readonly Addition[] {
  const names = uses.filter((use) => specKindOf(use.kind) === kind).map((use) => use.name);
  const argument = call.arguments[0];
  if (names.length === 0 || argument === undefined) return [];
  const type = typeOfArgument(argument, kind, reader);
  if (type !== undefined) return [{ kind, type, needs: coreTypesIn(type) }];
  if (kind !== 'errors') return [];
  return declaredNames(names, reader.file).map((name) => ({ kind, type: name, needs: [] }));
}

function targetOf(opNode: CallExpression): OpTarget | undefined {
  const builder = opNode.expression;
  if (!isCallExpression(builder)) return undefined;
  const spec = builder.typeArguments?.[0];
  if (spec === undefined) return { builder, spec };
  return isTypeLiteralNode(spec) ? { builder, spec } : undefined;
}

function additionsByOp(
  uses: readonly UndeclaredUse[],
  reader: SpecReader,
): ReadonlyMap<CallExpression, OpAdditions> {
  const byOp = new Map<CallExpression, OpAdditions>();
  for (const [call, atCall] of Map.groupBy(uses, (use) => use.callNode)) {
    const opNode = atCall[0]?.opNode;
    const target = opNode === undefined ? undefined : targetOf(opNode);
    if (target === undefined) continue;
    const found = (['errors', 'deps'] as const).flatMap((kind) =>
      additionsOf(call, kind, atCall, reader),
    );
    const earlier = byOp.get(target.builder)?.additions ?? [];
    byOp.set(target.builder, { target, additions: [...earlier, ...found] });
  }
  return byOp;
}

export function widenSpecsForUses(
  file: SourceFile,
  uses: readonly UndeclaredUse[],
  context: FixContext,
): string | undefined {
  const reader: SpecReader = { file, coreOf: coreCalleeOfFile(file) };
  const edits: TextEdit[] = [];
  const wanted = new Set<string>();
  for (const { target, additions } of additionsByOp(uses, reader).values()) {
    const edit = specEdit(file, target, additions);
    if (edit === undefined) continue;
    edits.push(edit);
    for (const name of additions.flatMap((addition) => addition.needs)) wanted.add(name);
  }
  if (edits.length === 0) return undefined;
  const have = moduleNames(file);
  const from = packageSpecifier('core', styleOfSource(file, context.importStyle));
  const missing = [...wanted].filter((name) => !have.has(name)).toSorted();
  if (missing.length > 0)
    edits.push(importEdit(file, `import type { ${missing.join(', ')} } from '${from}';`));
  return applyEdits(file.text, edits);
}
