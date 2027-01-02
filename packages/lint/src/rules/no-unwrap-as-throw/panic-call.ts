import type { Context, Node, Scope } from '@oxlint/plugins';
import { isRecord, nameOrValueOf, span } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { BORDER_EXPORT_SOURCES } from '../../kit/export-calls.ts';
import { importDeclarations, resolvesToImport, scopeOf, variableNamed } from '../../kit/imports.ts';
import { listOf } from '../../kit/node-guards.ts';

export interface PanicAccess {
  readonly text: string;
  readonly importAfter?: NodeRecord;
}

const PANIC = 'panic';

function isBorderValueImport(declaration: NodeRecord): boolean {
  const source = nameOrValueOf(declaration['source']);
  return (
    declaration['importKind'] !== 'type' &&
    source !== undefined &&
    BORDER_EXPORT_SOURCES.includes(source)
  );
}

function namedValueSpecifiers(program: Node): readonly NodeRecord[] {
  return importDeclarations(program)
    .filter(isBorderValueImport)
    .flatMap((declaration) => listOf(declaration['specifiers']))
    .filter(
      (specifier): specifier is NodeRecord =>
        isRecord(specifier) &&
        specifier['type'] === 'ImportSpecifier' &&
        specifier['importKind'] !== 'type',
    );
}

function panicLocals(specifiers: readonly NodeRecord[]): readonly string[] {
  return specifiers
    .filter((specifier) => nameOrValueOf(specifier['imported']) === PANIC)
    .flatMap((specifier) => {
      const local = nameOrValueOf(specifier['local']);
      return local === undefined ? [] : [local];
    });
}

function isFreeName(context: Context, scope: Scope | null, name: string): boolean {
  return (
    variableNamed(scope, name) === undefined &&
    context.sourceCode.scopeManager.globalScope?.through.some(
      (use) => use.identifier.name === name,
    ) !== true
  );
}

function namedAccess(context: Context, program: Node, call: NodeRecord): PanicAccess | undefined {
  const specifiers = namedValueSpecifiers(program);
  const locals = panicLocals(specifiers);
  const scope = scopeOf(context, call);
  const visible = locals.find((local) => resolvesToImport(scope, local));
  if (visible !== undefined) return { text: visible };
  const last = specifiers.at(-1);
  if (locals.length > 0 || last === undefined || !isFreeName(context, scope, PANIC)) {
    return undefined;
  }
  return { text: PANIC, importAfter: last };
}

function memberAccess(context: Context, callee: NodeRecord): PanicAccess | undefined {
  const property = callee['property'];
  if (!isRecord(property)) return undefined;
  const kept = context.sourceCode.text.slice(span(callee)[0], span(property)[0]);
  return { text: `${kept}${PANIC}` };
}

export function panicAccess(
  context: Context,
  program: Node,
  call: NodeRecord,
): PanicAccess | undefined {
  const callee = call['callee'];
  if (!isRecord(callee) || callee['type'] !== 'MemberExpression') {
    return namedAccess(context, program, call);
  }
  return memberAccess(context, callee);
}
