import { importedLocalNames } from '../../src/kit/imports.ts';
import { asRecord, identifierName, isRecord, nodesOf, rangeOf } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { findAll, parse } from './parse.ts';

export interface SplitSample {
  readonly imports: string;
  readonly rest: string;
  readonly locals: readonly string[];
}

export function splitSample(code: string): SplitSample {
  const statements = nodesOf(asRecord(parse(code).program)['body']);
  const imports = statements.filter((statement) => statement['type'] === 'ImportDeclaration');
  const end = Math.max(0, ...imports.map((statement) => rangeOf(statement)[1]));
  return {
    imports: code.slice(0, end),
    rest: code.slice(end),
    locals: imports.flatMap(importedLocalNames),
  };
}

export function hiddenByParameters(code: string): string {
  const { imports, rest, locals } = splitSample(code);
  const params = locals.map((name) => `${name}: Local`).join(', ');
  return `${imports}\nfunction hidden(${params}) {${rest.replaceAll(/^export /gmu, '')}\n}`;
}

function calledObjects(code: string): readonly NodeRecord[] {
  const { locals } = splitSample(code);
  return findAll(parse(code).program, (node) => asRecord(node)['type'] === 'CallExpression')
    .map((call) => asRecord(call)['callee'])
    .filter(isRecord)
    .filter((callee) => callee['type'] === 'MemberExpression')
    .map((callee) => callee['object'])
    .filter(isRecord)
    .filter((object) => locals.includes(identifierName(object) ?? ''));
}

export function parenthesizedModules(code: string): string {
  const ranges = calledObjects(code)
    .map(rangeOf)
    .toSorted(([left], [right]) => right - left);
  let text = code;
  for (const [start, end] of ranges) {
    text = `${text.slice(0, start)}(${text.slice(start, end)})${text.slice(end)}`;
  }
  return text;
}

export function withByteOrderMark(code: string): string {
  return `\uFEFF${code}`;
}

export function withWindowsLines(code: string): string {
  return code.replaceAll('\n', '\r\n');
}
