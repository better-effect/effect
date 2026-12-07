import type { SourceCode } from '@oxlint/plugins';
import { isRecord, parentOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { nameOf, schemaMember } from './model.ts';
import type { Bindings } from './model.ts';

/** A top-level `const format = SchemaIssue.makeFormatterStandardSchemaV1()` and what its uses allow. */
export interface Formatter {
  readonly declaration: NodeRecord;
  /** True when every use is `format(<expr>.issue)`, so the factory can go. */
  readonly removable: boolean;
}

/** True for `<expr>.issue` (a non-computed member). */
export function isIssueRead(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    node['type'] === 'MemberExpression' &&
    node['computed'] !== true &&
    nameOf(node['property']) === 'issue'
  );
}

/** True when `use` is the callee of a call with the single argument `<expr>.issue`. */
function isConvertibleUse(use: NodeRecord): boolean {
  const call = parentOf(use);
  if (call === undefined || call['type'] !== 'CallExpression' || call['callee'] !== use)
    return false;
  const args = call['arguments'] as readonly unknown[];
  return args.length === 1 && isIssueRead(args[0]);
}

function isFactoryCall(init: unknown, bindings: Bindings): boolean {
  return (
    isRecord(init) &&
    init['type'] === 'CallExpression' &&
    schemaMember(init['callee'], bindings, 'SchemaIssue') === 'makeFormatterStandardSchemaV1'
  );
}

function formatterOf(
  sourceCode: SourceCode,
  statement: NodeRecord,
  bindings: Bindings,
): readonly [string, Formatter] | undefined {
  if (statement['type'] !== 'VariableDeclaration') return undefined;
  const declarators = statement['declarations'] as readonly NodeRecord[];
  const [declarator] = declarators;
  if (declarators.length !== 1 || declarator === undefined) return undefined;
  const name = nameOf(declarator['id']);
  if (name === undefined || !isFactoryCall(declarator['init'], bindings)) return undefined;
  const uses = sourceCode
    .getDeclaredVariables(
      declarator as unknown as Parameters<SourceCode['getDeclaredVariables']>[0],
    )
    .flatMap((variable) => variable.references)
    .map((reference) => reference.identifier as unknown as NodeRecord)
    .filter((identifier) => identifier !== declarator['id']);
  return [name, { declaration: statement, removable: uses.every(isConvertibleUse) }];
}

/** The formatter factories of the file, by the name they are bound to. */
export function collectFormatters(
  sourceCode: SourceCode,
  program: NodeRecord,
  bindings: Bindings,
): ReadonlyMap<string, Formatter> {
  const found = new Map<string, Formatter>();
  for (const statement of program['body'] as readonly NodeRecord[]) {
    const entry = formatterOf(sourceCode, statement, bindings);
    if (entry !== undefined) found.set(entry[0], entry[1]);
  }
  return found;
}
