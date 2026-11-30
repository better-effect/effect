import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, isRecord, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { superTypeArgs } from '../../kit/text.ts';

/** Indentation of one nesting level in generated class bodies. */
const STEP = '  ';

/** Plain-class rewrite of a `Data.TaggedClass` or `Data.Class` heritage: the replacement range and text. */
export interface ClassRewrite {
  readonly range: readonly [number, number];
  readonly text: string;
}

interface Field {
  readonly name: string;
  readonly optional: boolean;
  readonly type: string;
}

function fieldOf(member: NodeRecord, sourceCode: SourceCode): Field | undefined {
  const key = member['key'];
  const annotation = member['typeAnnotation'];
  if (member['type'] !== 'TSPropertySignature' || member['computed'] === true) return undefined;
  if (!isRecord(key) || key['type'] !== 'Identifier' || typeof key['name'] !== 'string') {
    return undefined;
  }
  if (!isRecord(annotation) || !isRecord(annotation['typeAnnotation'])) return undefined;
  return {
    name: key['name'],
    optional: member['optional'] === true,
    type: sourceCode.getText(asNode(annotation['typeAnnotation'])),
  };
}

/** Fields of the type literal given as the class type argument; undefined when it is not a plain list of properties. */
function fieldsOf(typeArgument: NodeRecord, sourceCode: SourceCode): readonly Field[] | undefined {
  const members = typeArgument['type'] === 'TSTypeLiteral' ? typeArgument['members'] : undefined;
  if (!Array.isArray(members)) return undefined;
  const fields: Field[] = [];
  for (const member of members as readonly NodeRecord[]) {
    const field = fieldOf(member, sourceCode);
    if (field === undefined) return undefined;
    fields.push(field);
  }
  return fields;
}

function lineIndent(sourceCode: SourceCode, node: NodeRecord): string {
  const line = (node['loc'] as { start: { line: number } }).start.line;
  const text = sourceCode.lines[line - 1] ?? '';
  return /^\s*/.exec(text)?.[0] ?? '';
}

/** End offset of the class heritage: the super class or, when it is later, its type argument list. */
function heritageEnd(klass: NodeRecord, superClass: NodeRecord): number {
  let end = rangeOf(superClass)[1];
  for (const key of ['superTypeArguments', 'superTypeParameters']) {
    const holder = klass[key];
    if (isRecord(holder)) end = Math.max(end, rangeOf(holder)[1]);
  }
  return end;
}

/** Offset after the class name and type parameters, where the `extends` clause starts. */
function nameEnd(klass: NodeRecord): number {
  const parameters = klass['typeParameters'];
  const id = klass['id'];
  if (isRecord(parameters)) return rangeOf(parameters)[1];
  return isRecord(id) ? rangeOf(id)[1] : rangeOf(klass)[0] + 'class'.length;
}

/** The class type argument and its fields; undefined when there are several arguments or it is not a plain property list. */
function classFields(
  klass: NodeRecord,
  sourceCode: SourceCode,
): { readonly argument: Node | undefined; readonly fields: readonly Field[] } | undefined {
  const typeArguments = superTypeArgs(asNode(klass));
  if (typeArguments.length > 1) return undefined;
  const argument: Node | undefined = typeArguments[0];
  if (argument === undefined && typeArguments.length > 0) return undefined;
  const fields =
    argument === undefined ? [] : fieldsOf(argument as unknown as NodeRecord, sourceCode);
  return fields === undefined ? undefined : { argument, fields };
}

/** Rows of the generated body: `kind`, a readonly property per field and the constructor taking `fields`. */
function generatedRows(
  tag: string | undefined,
  fields: readonly Field[],
  argument: Node | undefined,
  inner: string,
  sourceCode: SourceCode,
): string[] {
  const rows: string[] = [];
  if (tag !== undefined) rows.push(`${inner}readonly kind = ${tag};`);
  for (const field of fields) {
    rows.push(`${inner}readonly ${field.name}${field.optional ? '?' : ''}: ${field.type};`);
  }
  if (fields.length > 0 && argument !== undefined) {
    rows.push(`${inner}constructor(fields: ${sourceCode.getText(argument)}) {`);
    for (const field of fields)
      rows.push(`${inner}${STEP}this.${field.name} = fields.${field.name};`);
    rows.push(`${inner}}`);
  }
  return rows;
}

/**
 * Plain class replacing `class X extends Data.TaggedClass('T')<F> { ... }` (`tag` given) or `Data.Class<F>`
 * (`tag` undefined): `kind` (H7, literal type inferred from the readonly initializer) when tagged, a readonly property per field of `F`, a constructor taking `fields`,
 * then the existing members. Undefined when the type argument is not an object type literal of simple properties.
 */
export function plainClassRewrite(
  klass: NodeRecord,
  superClass: NodeRecord,
  tag: string | undefined,
  sourceCode: SourceCode,
): ClassRewrite | undefined {
  const parsed = classFields(klass, sourceCode);
  const body = klass['body'];
  if (parsed === undefined || !isRecord(body)) return undefined;
  const indent = lineIndent(sourceCode, klass);
  const inner = indent + STEP;
  const rows = generatedRows(tag, parsed.fields, parsed.argument, inner, sourceCode);
  const [bodyStart, bodyEnd] = rangeOf(body);
  const existing = sourceCode.text.slice(bodyStart + 1, bodyEnd - 1).trim();
  if (existing !== '') rows.push(`${inner}${existing}`);
  const newBody = rows.length === 0 ? '{}' : `{\n${rows.join('\n')}\n${indent}}`;
  const start = nameEnd(klass);
  const between = sourceCode.text.slice(heritageEnd(klass, superClass), bodyStart);
  return { range: [start, bodyEnd], text: `${between.trimEnd() === '' ? ' ' : between}${newBody}` };
}
