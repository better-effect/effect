import type { Fix, Fixer } from '@oxlint/plugins';
import { isRecord, span, nodesOf } from '../../kit/ast.ts';
import type { NodeRecord } from '../../kit/ast.ts';
import type { SignalTarget } from './matching.ts';

export type Insertion =
  | { readonly kind: 'valid' }
  | { readonly kind: 'none' }
  | { readonly kind: 'fix'; readonly edit: (fixer: Fixer) => readonly Fix[] };

const VALID: Insertion = Object.freeze({ kind: 'valid' });
const NONE: Insertion = Object.freeze({ kind: 'none' });

function keyName(property: NodeRecord): string | undefined {
  const key = property['key'];
  if (!isRecord(key) || property['computed'] === true) return undefined;
  if (key['type'] === 'Identifier') return String(key['name']);
  return typeof key['value'] === 'string' ? key['value'] : undefined;
}

function propertyText(option: string, valueText: string): string {
  return option === valueText ? option : `${option}: ${valueText}`;
}

function leadingWhitespace(text: string, offset: number): string {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const match = /^[ \t]*/.exec(text.slice(lineStart, offset));
  return match === null ? '' : match[0];
}

function appendProperty(
  literal: NodeRecord,
  properties: readonly NodeRecord[],
  text: string,
  property: string,
): (fixer: Fixer) => readonly Fix[] {
  const [start, end] = span(literal);
  const last = properties[properties.length - 1];
  if (last === undefined)
    return (fixer) => [fixer.replaceTextRange([start, end], `{ ${property} }`)];
  const [lastStart, lastEnd] = span(last);
  const between = text.slice(lastEnd, end - 1);
  const trailingComma = /^\s*,/.test(between);
  if (!between.includes('\n')) {
    return (fixer) => [
      trailingComma
        ? fixer.insertTextAfterRange([lastEnd, lastEnd + between.indexOf(',') + 1], ` ${property},`)
        : fixer.insertTextAfterRange([lastEnd, lastEnd], `, ${property}`),
    ];
  }
  const indent = leadingWhitespace(text, lastStart);
  const newline = text.indexOf('\n', lastEnd);
  const lineEnd = text.charAt(newline - 1) === '\r' ? newline - 1 : newline;
  const added = `\n${indent}${property}${trailingComma ? ',' : ''}`;
  return (fixer) => [
    ...(trailingComma ? [] : [fixer.insertTextAfterRange([lastEnd, lastEnd], ',')]),
    fixer.insertTextAfterRange([lineEnd, lineEnd], added),
  ];
}

function planExisting(
  existing: NodeRecord,
  requestStyle: boolean,
  option: string,
  valueText: string,
  text: string,
): Insertion {
  if (existing['type'] !== 'ObjectExpression') {
    if (!requestStyle) return VALID;
    return {
      kind: 'fix',
      edit: (fixer) => [
        fixer.insertTextBeforeRange(span(existing), `{ ${propertyText(option, valueText)} }, `),
      ],
    };
  }
  const properties = nodesOf(existing['properties']);
  if (properties.some((property) => property['type'] !== 'Property')) return VALID;
  if (properties.some((property) => keyName(property) === option)) return VALID;
  return {
    kind: 'fix',
    edit: appendProperty(existing, properties, text, propertyText(option, valueText)),
  };
}

function planAppended(
  args: readonly NodeRecord[],
  first: NodeRecord,
  index: number,
  option: string,
  valueText: string,
): Insertion {
  const padding = 'undefined, '.repeat(index - args.length);
  const last = args[args.length - 1] ?? first;
  const [, lastEnd] = span(last);
  return {
    kind: 'fix',
    edit: (fixer) => [
      fixer.insertTextAfterRange(
        [lastEnd, lastEnd],
        `, ${padding}{ ${propertyText(option, valueText)} }`,
      ),
    ],
  };
}

export function planInsertion(
  call: NodeRecord,
  target: SignalTarget,
  valueText: string,
  text: string,
): Insertion {
  const args = nodesOf(call['arguments']);
  if (args.some((argument) => argument['type'] === 'SpreadElement')) return VALID;
  const first = args[0];
  if (first === undefined) return NONE;
  const requestStyle = target.argIndex === undefined;
  const index = target.argIndex ?? (first['type'] === 'ObjectExpression' ? 0 : 1);
  const existing = args[index];
  if (existing !== undefined) {
    return planExisting(existing, requestStyle, target.option, valueText, text);
  }
  return planAppended(args, first, index, target.option, valueText);
}
