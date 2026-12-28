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

const MAY_DISABLE = Object.freeze(
  /^\s*(?:eslint|oxlint|rslint)-disable(?:-next-line|-line)?(?:\s+([^]*))?$/u,
);
const REASON = Object.freeze(/(?:^|\s)-{2,}\s[^]*$/u);

function mayBeDisabled(sourceCode: SourceCode): boolean {
  return sourceCode.getAllComments().some(({ value }) => {
    const found = MAY_DISABLE.exec(value);
    if (found === null) return false;
    const rules = (found[1] ?? '')
      .replace(REASON, '')
      .split(',')
      .map((rule) =>
        rule
          .trim()
          .replace(/^(['"])(.*)\1$/u, '$2')
          .trim(),
      )
      .filter((rule) => rule !== '');
    return rules.length === 0 || rules.some((rule) => rule.includes('migrate-schema'));
  });
}

function decoderIsMigrated(call: NodeRecord, file: SchemaFile): boolean {
  const callee = childOf(call, 'callee');
  if (callee === undefined) return false;
  const [calleeStart, calleeEnd] = rangeOf(callee);
  return (
    !mayBeDisabled(file.sourceCode) &&
    keepsFix(file.sourceCode, {
      range: [calleeStart, calleeEnd],
      text: emittedName(file.sourceCode, 'decode'),
    })
  );
}

function isKeptUse(identifier: unknown, file: SchemaFile): boolean {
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

function hasKeptUsesOnly(file: SchemaFile, declaration: NodeRecord): boolean {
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
  const file: SchemaFile = { sourceCode, bindings };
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
