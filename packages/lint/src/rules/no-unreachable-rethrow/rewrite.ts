import type { Context, Fix, Variable } from '@oxlint/plugins';
import type { CompilerOptions } from 'typescript';
import {
  asNode,
  asRecord,
  identifierName,
  isInside,
  isRecord,
  nodesOf,
  rangeOf,
  rootIdentifier,
  span,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { BeName } from '../../kit/better-effect-imports.ts';
import { freeName } from '../../kit/emitted-names.ts';
import { importDeclarations, importedLocalNames } from '../../kit/imports.ts';
import type { TypedServices } from '../../kit/typed.ts';
import { strandsPrivateMember } from './private-members.ts';
import { rootVariableOf, variableOf, variablesUsedIn } from './related-names.ts';

export interface Rewrite {
  readonly context: Context;
  readonly services: TypedServices;
  readonly options: CompilerOptions;
  readonly names: ReadonlyMap<string, BeName>;
  readonly call: NodeRecord;
  readonly result: NodeRecord;
}

interface Written {
  readonly imported: string;
  readonly local: string;
  readonly missing: boolean;
}

const SELF_NAMED: ReadonlySet<string> = new Set([
  'ClassName',
  'FunctionName',
  'TSEnumName',
  'TSModuleName',
  'Type',
]);

export function importOf(context: Context, callee: unknown): NodeRecord | undefined {
  const name = identifierName(rootIdentifier(callee));
  if (name === undefined) return undefined;
  return importDeclarations(context.sourceCode.ast).find((statement) =>
    importedLocalNames(statement).includes(name),
  );
}

function writtenName({ context, names }: Rewrite, imported: string): Written {
  const found = [...names].find(([, bound]) => bound.name === imported);
  return found === undefined
    ? { imported, local: freeName(context.sourceCode, imported), missing: true }
    : { imported, local: found[0], missing: false };
}

function specifierText({ imported, local }: Written): string {
  return imported === local ? imported : `${imported} as ${local}`;
}

function isOwnRead(variable: Variable, identifier: NodeRecord): boolean {
  return variable.defs.some(
    ({ type, node }) => SELF_NAMED.has(type) && isInside(identifier, asRecord(node)),
  );
}

function isReadOutside(variable: Variable, call: NodeRecord): boolean {
  return variable.references.some((reference) => {
    const identifier = asRecord(reference.identifier);
    return reference.isRead() && !isInside(identifier, call) && !isOwnRead(variable, identifier);
  });
}

function mustBeRead(options: CompilerOptions, variable: Variable): boolean {
  return variable.defs.some(({ type, node }) => {
    const isParameter = type === 'Parameter' || asRecord(node)['type'] === 'TSTypeParameter';
    return (isParameter ? options.noUnusedParameters : options.noUnusedLocals) === true;
  });
}

function isKeptImport(variable: Variable, kept: ReadonlySet<string | undefined>): boolean {
  return kept.has(variable.name) && variable.defs.some(({ type }) => type === 'ImportBinding');
}

function dropsLastRead(
  { context, services, options, call, result }: Rewrite,
  imports: ReadonlySet<string | undefined>,
): boolean {
  const root = rootVariableOf(context, result);
  const dropsVariable = variablesUsedIn(context, nodesOf(call['arguments'])).some(
    ({ variable }) =>
      variable !== root &&
      !isKeptImport(variable, imports) &&
      mustBeRead(options, variable) &&
      variable.defs.some((definition) => !isInside(asRecord(definition.name), call)) &&
      !isReadOutside(variable, call),
  );
  if (dropsVariable) return true;
  return options.noUnusedLocals === true && strandsPrivateMember(services, call, result);
}

const CONTINUATION: Readonly<RegExp> = Object.freeze(/^[(+\-/<[`]/u);

const KEYWORD_END: Readonly<RegExp> = Object.freeze(/[a-z]$/u);

function separatorFor({ sourceCode }: Context, declaration: NodeRecord): string {
  const statements = nodesOf(asRecord(sourceCode.ast)['body']);
  const at = statements.indexOf(declaration);
  const previous = statements[at - 1];
  const next = statements[at + 1];
  if (previous === undefined || next === undefined) return '';
  const isOpen = !sourceCode.getText(asNode(previous)).endsWith(';');
  return isOpen && CONTINUATION.test(sourceCode.getText(asNode(next))) ? ';' : '';
}

function withoutCallee(
  context: Context,
  declaration: NodeRecord,
  name: string,
  added: string,
): Fix {
  const specifiers = nodesOf(declaration['specifiers']);
  const at = specifiers.findIndex((entry) => identifierName(entry['local']) === name);
  const [start, end] = span(specifiers[at] ?? declaration);
  if (added !== '') return { range: [start, end], text: added };
  const next = specifiers[at + 1];
  if (next !== undefined) return { range: [start, rangeOf(next)[0]], text: '' };
  const previous = specifiers[at - 1];
  if (previous !== undefined) return { range: [rangeOf(previous)[1], end], text: '' };
  return { range: span(declaration), text: separatorFor(context, declaration) };
}

function importFixes(
  { context, options, call }: Rewrite,
  callee: NodeRecord,
  written: readonly Written[],
): readonly Fix[] {
  const added = written
    .filter((name) => name.missing)
    .map(specifierText)
    .join(', ');
  const declaration = importOf(context, callee);
  const last = nodesOf(declaration?.['specifiers']).at(-1);
  if (declaration === undefined || last === undefined) return [];
  const variable = variableOf(context, callee);
  const isLastUse =
    options.noUnusedLocals === true && variable !== undefined && !isReadOutside(variable, call);
  if (isLastUse) return [withoutCallee(context, declaration, variable.name, added)];
  const [, end] = span(last);
  return added === '' ? [] : [{ range: [end, end], text: `, ${added}` }];
}

function callFix({ sourceCode }: Context, call: NodeRecord, text: string): Fix {
  const [start, end] = span(call);
  const joins = KEYWORD_END.test(sourceCode.text.slice(Math.max(0, start - 1), start));
  return { range: [start, end], text: joins ? ` ${text}` : text };
}

export function rewriteFixes(rewrite: Rewrite): readonly Fix[] {
  const { context, call, result } = rewrite;
  const callee = call['callee'];
  if (!isRecord(callee)) return [];
  const isNamespace = callee['type'] === 'MemberExpression';
  const root = identifierName(rootIdentifier(callee));
  const helpers = isNamespace
    ? []
    : ['panic', 'causeOf'].map((imported) => writtenName(rewrite, imported));
  const imports = new Set([root, ...helpers.map(({ local }) => local)]);
  if (dropsLastRead(rewrite, imports)) return [];
  const [panic, causeOf] = isNamespace
    ? [`${String(root)}.panic`, `${String(root)}.causeOf`]
    : helpers.map(({ local }) => local);
  const text = context.sourceCode.getText(asNode(result));
  return [
    ...(isNamespace ? [] : importFixes(rewrite, callee, helpers)),
    callFix(context, call, `${String(panic)}(${String(causeOf)}(${text}))`),
  ];
}
