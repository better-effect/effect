import type { Node, SourceCode } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, nodesOf, rangeOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import { lineIndent, superTypeArgs } from '../../kit/text.ts';

const STEP = '  ';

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

function fieldsOf(typeArgument: NodeRecord, sourceCode: SourceCode): readonly Field[] | undefined {
  const members = typeArgument['type'] === 'TSTypeLiteral' ? typeArgument['members'] : undefined;
  if (!Array.isArray(members)) return undefined;
  const fields: Field[] = [];
  for (const member of nodesOf(members)) {
    const field = fieldOf(member, sourceCode);
    if (field === undefined) return undefined;
    fields.push(field);
  }
  return fields;
}

function heritageEnd(klass: NodeRecord, superClass: NodeRecord): number {
  let end = rangeOf(superClass)[1];
  for (const key of ['superTypeArguments', 'superTypeParameters']) {
    const holder = klass[key];
    if (isRecord(holder)) end = Math.max(end, rangeOf(holder)[1]);
  }
  return end;
}

function nameEnd(klass: NodeRecord): number {
  const parameters = klass['typeParameters'];
  const id = klass['id'];
  if (isRecord(parameters)) return rangeOf(parameters)[1];
  return isRecord(id) ? rangeOf(id)[1] : rangeOf(klass)[0] + 'class'.length;
}

function classFields(
  klass: NodeRecord,
  sourceCode: SourceCode,
): { readonly argument: Node | undefined; readonly fields: readonly Field[] } | undefined {
  const typeArguments = superTypeArgs(asNode(klass));
  if (typeArguments.length > 1) return undefined;
  const argument: Node | undefined = typeArguments[0];
  if (argument === undefined && typeArguments.length > 0) return undefined;
  const fields = argument === undefined ? [] : fieldsOf(asRecord(argument), sourceCode);
  return fields === undefined ? undefined : { argument, fields };
}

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
