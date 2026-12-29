import type { SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { declaratorOfAwaitedRun, exitUsage } from '../migrate-run/exit-usage.ts';
import type { ExitUsage } from '../migrate-run/exit-usage.ts';
import type { Bindings } from './layers.ts';

function isOwnStatement(call: NodeRecord): boolean {
  const parent = parentOf(call);
  const outer = parent?.['type'] === 'AwaitExpression' ? parentOf(parent) : parent;
  return outer?.['type'] === 'ExpressionStatement';
}

function isLocalPlain(declarator: NodeRecord): boolean {
  const id = declarator['id'];
  const declaration = parentOf(declarator);
  const holder = declaration === undefined ? undefined : parentOf(declaration);
  return (
    isRecord(id) && !isRecord(id['typeAnnotation']) && holder?.['type'] !== 'ExportNamedDeclaration'
  );
}

export function runtimeExitReads(
  sourceCode: SourceCode,
  call: NodeRecord,
  bindings: Bindings,
): ExitUsage {
  if (isOwnStatement(call)) return { edits: [], unrecognised: [] };
  const declarator = declaratorOfAwaitedRun(asNode(call));
  const usage =
    declarator === undefined || !isLocalPlain(declarator)
      ? undefined
      : exitUsage(sourceCode, declarator, bindings);
  return usage ?? { edits: [], unrecognised: [call] };
}
