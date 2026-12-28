import type { Context, SourceCode } from '@oxlint/plugins';
import {
  asRecord,
  isRecord,
  nameOrValueOf,
  nodesOf,
  parentOf,
  rangeOf,
  stringTextOf,
} from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { applyEdits } from '../../kit/edits.ts';
import type { Edit } from '../../kit/edits.ts';
import { declaredNames, emittedName } from '../../kit/emitted-names.ts';
import { importDeclarations } from '../../kit/imports.ts';
import { keepsFix } from '../../kit/keep-comments.ts';
import {
  childOf,
  declaredVariablesAt,
  listOf,
  scopeAt,
  visibleVariable,
} from '../../kit/node-guards.ts';
import { ZOD_NAMESPACE, lineEnding } from '../migrate-imports/support.ts';
import { isInsideModelClass } from './model-class.ts';
import { nameOf, schemaMember } from './model.ts';
import type { Bindings } from './model.ts';
import { isInsideKept } from './tagged.ts';
import type { SchemaFile } from './tagged-shape.ts';

const SIBLING_SUFFIXES: readonly string[] = Object.freeze(['Insert', 'Update', 'Json']);

const TYPE_USE_PARENTS: ReadonlySet<unknown> = new Set([
  'TSTypeReference',
  'TSInterfaceHeritage',
  'TSClassImplements',
]);

interface ModelClass {
  readonly name: string;
  readonly declaration: NodeRecord;
  readonly fields: NodeRecord;
}

function onlyArgument(call: NodeRecord): NodeRecord | undefined {
  if (call['type'] !== 'CallExpression') return undefined;
  const args = listOf(call['arguments']);
  const [only] = args;
  return args.length === 1 && isRecord(only) ? only : undefined;
}

function fieldEdits(schema: NodeRecord, bindings: Bindings): readonly Edit[] | undefined {
  if (schemaMember(schema, bindings, 'Schema') === 'String') {
    return [{ range: rangeOf(schema), text: 'z.string()' }];
  }
  if (isRecord(schema['typeArguments'])) return undefined;
  const callee = childOf(schema, 'callee');
  const argument = onlyArgument(schema);
  if (callee === undefined || argument === undefined) return undefined;
  const member = schemaMember(callee, bindings, 'Schema');
  if (member === 'optionalKey') {
    return renamed(callee, 'z.optional', fieldEdits(argument, bindings));
  }
  return member === 'Struct'
    ? renamed(callee, 'z.object', shapeEdits(argument, bindings))
    : undefined;
}

function renamed(
  callee: NodeRecord,
  text: string,
  inner: readonly Edit[] | undefined,
): readonly Edit[] | undefined {
  return inner === undefined ? undefined : [{ range: rangeOf(callee), text }, ...inner];
}

function shapeEdits(shape: NodeRecord, bindings: Bindings): readonly Edit[] | undefined {
  if (shape['type'] !== 'ObjectExpression') return undefined;
  const edits: Edit[] = [];
  for (const property of nodesOf(shape['properties'])) {
    const value = childOf(property, 'value');
    const found = value === undefined ? undefined : fieldEdits(value, bindings);
    if (found === undefined) return undefined;
    edits.push(...found);
  }
  return edits;
}

function ownerOf(node: NodeRecord | undefined, key: string): NodeRecord | undefined {
  const parent = node === undefined ? undefined : parentOf(node);
  return parent?.[key] === node ? parent : undefined;
}

function isBareClass(declaration: NodeRecord): boolean {
  const lists = [
    declaration['decorators'],
    declaration['implements'],
    childOf(declaration, 'body')?.['body'],
  ];
  return (
    declaration['type'] === 'ClassDeclaration' &&
    declaration['abstract'] !== true &&
    declaration['declare'] !== true &&
    !isRecord(declaration['typeParameters']) &&
    !isRecord(declaration['superTypeArguments']) &&
    lists.every((list) => listOf(list).length === 0)
  );
}

function selfNameOf(call: NodeRecord): string | undefined {
  const params = listOf(childOf(call, 'typeArguments')?.['params']);
  const [self] = params;
  if (params.length !== 1 || !isRecord(self) || isRecord(self['typeArguments'])) return undefined;
  return nameOf(self['typeName']);
}

function modelClassAt(member: NodeRecord): ModelClass | undefined {
  const named = ownerOf(member, 'callee');
  const built = ownerOf(named, 'callee');
  const declaration = ownerOf(built, 'superClass');
  if (named === undefined || built === undefined || declaration === undefined) return undefined;
  const name = nameOf(declaration['id']);
  const fields = onlyArgument(built);
  if (name === undefined || fields === undefined || !isBareClass(declaration)) return undefined;
  if (isRecord(built['typeArguments'])) return undefined;
  const isNamed = stringTextOf(onlyArgument(named)) !== undefined && selfNameOf(named) === name;
  return isNamed ? { name, declaration, fields } : undefined;
}

function isTypeUse(parent: NodeRecord | undefined): boolean {
  if (TYPE_USE_PARENTS.has(parent?.['type'])) return true;
  if (parent?.['type'] !== 'ExportSpecifier') return false;
  return parent['exportKind'] === 'type' || parentOf(parent)?.['exportKind'] === 'type';
}

const LINT_DIRECTIVE = Object.freeze(
  /^(eslint|oxlint|rslint)-(disable-next-line|disable-line|disable|enable)(?:\s+([^]*))?$/u,
);
const REASON_SEPARATOR = Object.freeze(/\s-{2,}\s/u);
const QUOTED = Object.freeze(/^(["'])(.*)\1$/u);

interface Directive {
  readonly kind: string;
  readonly start: number;
  readonly line: number;
}

interface DirectiveHost {
  readonly isOxlint: boolean;
  readonly ruleNames: readonly string[];
}

interface ModelFile extends SchemaFile {
  readonly directives: readonly Directive[];
}

function directiveHostOf(context: Context): DirectiveHost {
  const options: unknown = context.languageOptions;
  const parser = isRecord(options) ? options['parser'] : undefined;
  const isOxlint = isRecord(parser) && parser['name'] === 'oxlint';
  return { isOxlint, ruleNames: isOxlint ? [context.id, 'migrate-schema'] : [context.id] };
}

function namesRule(list: string, { isOxlint, ruleNames }: DirectiveHost): boolean {
  const rules = list
    .split(isOxlint ? /[\s,]+/u : ',')
    .map((rule) => rule.trim().replace(QUOTED, '$2'))
    .filter((rule) => rule !== '');
  return rules.length === 0 || rules.some((rule) => ruleNames.includes(rule));
}

const isRegionKind = (kind: string): boolean => kind === 'disable' || kind === 'enable';

function directiveKindOf(value: string, host: DirectiveHost): string | undefined {
  const [text = ''] = value.split(REASON_SEPARATOR, 1);
  const [, tool, kind, list = ''] = LINT_DIRECTIVE.exec(text.trim()) ?? [];
  const ignoredTool = host.isOxlint ? 'rslint' : 'oxlint';
  return tool !== ignoredTool && namesRule(list, host) ? kind : undefined;
}

function isValidForm(
  kind: string,
  isLineComment: boolean,
  isOneLine: boolean,
  { isOxlint }: DirectiveHost,
): boolean {
  if (isOxlint) return true;
  if (isRegionKind(kind)) return !isLineComment;
  return kind !== 'disable-line' || isOneLine;
}

function directiveOf(
  sourceCode: SourceCode,
  comment: ReturnType<SourceCode['getAllComments']>[number],
  host: DirectiveHost,
): readonly Directive[] {
  const kind = directiveKindOf(comment.value, host);
  if (kind === undefined) return [];
  const [start, end] = rangeOf(asRecord(comment));
  const first = sourceCode.getLocFromIndex(start).line;
  const last = sourceCode.getLocFromIndex(end).line;
  if (!isValidForm(kind, comment.type === 'Line', first === last, host)) return [];
  return [{ kind, start, line: kind === 'disable-next-line' ? last + 1 : first }];
}

function directivesOf(context: Context): readonly Directive[] {
  const host = directiveHostOf(context);
  const { sourceCode } = context;
  if (!host.isOxlint) {
    const rawDirectives: unknown = sourceCode.getDisableDirectives().directives;
    return nodesOf(rawDirectives).flatMap((directive) => {
      const type = directive['type'];
      const ruleId = directive['ruleId'];
      const from = directive['from'];
      if (
        typeof type !== 'string' ||
        (ruleId !== null && typeof ruleId !== 'string') ||
        !isRecord(from) ||
        typeof from['line'] !== 'number' ||
        typeof from['column'] !== 'number' ||
        (ruleId !== null && !host.ruleNames.includes(ruleId))
      )
        return [];
      const line = from['line'];
      const column = from['column'];
      const lines = sourceCode.text.split(/\r\n|\r|\n/u);
      const start = lines.slice(0, line - 1).reduce((length, part) => length + part.length + 1, 0);
      return [{ kind: type, start: start + column, line }];
    });
  }
  return sourceCode.getAllComments().flatMap((comment) => directiveOf(sourceCode, comment, host));
}

function isDisabledAt({ sourceCode, directives }: ModelFile, offset: number): boolean {
  const { line } = sourceCode.getLocFromIndex(offset);
  const region = directives.findLast(({ kind, start }) => start <= offset && isRegionKind(kind));
  return (
    region?.kind === 'disable' ||
    directives.some(
      (found) =>
        found.line === line &&
        (found.kind === 'disable-line' || found.kind === 'disable-next-line'),
    )
  );
}

function decoderIsMigrated(call: NodeRecord, file: ModelFile): boolean {
  const callee = childOf(call, 'callee');
  if (callee === undefined) return false;
  const [start] = rangeOf(call);
  const [calleeStart, calleeEnd] = rangeOf(callee);
  return (
    !isDisabledAt(file, start) &&
    keepsFix(file.sourceCode, {
      range: [calleeStart, calleeEnd],
      text: emittedName(file.sourceCode, 'decode'),
    })
  );
}

function isKeptUse(identifier: unknown, file: ModelFile): boolean {
  const parent = isRecord(identifier) ? parentOf(identifier) : undefined;
  if (isTypeUse(parent)) return true;
  return (
    parent?.['type'] === 'CallExpression' &&
    parent['callee'] !== identifier &&
    schemaMember(parent['callee'], file.bindings, 'Schema') === 'decodeUnknownEffect' &&
    decoderIsMigrated(parent, file) &&
    !isInsideModelClass(parent, file.bindings) &&
    !isInsideKept(file, parent)
  );
}

function hasKeptUsesOnly(file: ModelFile, declaration: NodeRecord): boolean {
  return declaredVariablesAt(file.sourceCode, declaration).every(
    ({ defs, references }) =>
      defs.length === 1 && references.every(({ identifier }) => isKeptUse(identifier, file)),
  );
}

function exportedNames(sourceCode: SourceCode): readonly (string | undefined)[] {
  return nodesOf(asRecord(sourceCode.ast)['body']).flatMap((statement) =>
    [statement, ...nodesOf(statement['specifiers'])].map((node) => nameOrValueOf(node['exported'])),
  );
}

function isZodSpecifier(specifier: NodeRecord): boolean {
  if (nameOf(specifier['local']) !== ZOD_NAMESPACE.local) return false;
  if (specifier['importKind'] === 'type') return false;
  return (
    specifier['type'] === 'ImportNamespaceSpecifier' ||
    nameOrValueOf(specifier['imported']) === ZOD_NAMESPACE.local
  );
}

function isZodImport(declaration: NodeRecord): boolean {
  return (
    declaration['importKind'] !== 'type' &&
    nameOrValueOf(declaration['source']) === ZOD_NAMESPACE.source &&
    nodesOf(declaration['specifiers']).some(isZodSpecifier)
  );
}

function hasFreeNames(
  sourceCode: SourceCode,
  statement: NodeRecord,
  siblings: readonly string[],
): boolean {
  const taken = new Set([...declaredNames(sourceCode), ...exportedNames(sourceCode)]);
  if (siblings.some((sibling) => taken.has(sibling))) return false;
  const local = visibleVariable(scopeAt(sourceCode, statement), ZOD_NAMESPACE.local);
  return local === undefined || importDeclarations(sourceCode.ast).some(isZodImport);
}

export function siblingRewrite(
  context: Context,
  member: NodeRecord,
  bindings: Bindings,
): Edit | undefined {
  const { sourceCode } = context;
  const model = modelClassAt(member);
  if (model === undefined) return undefined;
  const { name, declaration, fields } = model;
  const exported = ownerOf(declaration, 'declaration');
  const statement = exported?.['type'] === 'ExportNamedDeclaration' ? exported : declaration;
  const edits = shapeEdits(fields, bindings);
  if (edits === undefined || parentOf(statement)?.['type'] !== 'Program') return undefined;
  const siblings = SIBLING_SUFFIXES.map((suffix) => `${name}${suffix}`);
  if (!hasFreeNames(sourceCode, statement, siblings)) return undefined;
  const file: ModelFile = { sourceCode, bindings, directives: directivesOf(context) };
  if (!hasKeptUsesOnly(file, declaration)) return undefined;
  const keyword = statement === declaration ? '' : 'export ';
  const rows = [
    `const ${name} = z.object(${applyEdits(sourceCode, rangeOf(fields), edits)});`,
    `type ${name} = z.infer<typeof ${name}>;`,
    ...siblings.map((sibling) => `const ${sibling} = ${name};`),
  ];
  const text = rows.map((row) => `${keyword}${row}`).join(lineEnding(sourceCode.text));
  return { range: rangeOf(statement), text };
}
