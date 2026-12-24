import { conditionOf, targetOf } from './route-lines.ts';
import type { RouteFile, RouteLine } from './route-lines.ts';

export interface DocLine {
  readonly condition: string;
  readonly target: string;
}
export interface RouteDocInput {
  readonly file: RouteFile;
  readonly text: string;
  readonly folder: string;
  readonly lines: readonly RouteLine[];
  readonly partial: boolean;
}

export function docLinesOf(text: string, folder: string): readonly DocLine[] {
  const inside = /<switch>([\s\S]*?)<\/switch>/u.exec(text)?.[1] ?? '';
  return inside
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .map((line) => ({ condition: conditionOf(line), target: targetOf(line, folder) }));
}

function keyOf(line: DocLine): string {
  return `${line.condition} -> ${line.target === '' ? 'none' : line.target}`;
}

export function routeDocProblems(input: RouteDocInput): readonly string[] {
  const doc = docLinesOf(input.text, input.folder);
  const code = input.lines.filter((line) => line.file === input.file);
  const problems: string[] = [];
  for (const [at, line] of doc.entries()) {
    const own = code[at];
    if (own === undefined) {
      if (!input.partial)
        problems.push(`${input.file}: the inventory has no line for ${keyOf(line)}`);
    } else if (own.condition !== line.condition) {
      problems.push(
        `${input.file}: line ${String(at + 1)} is "${line.condition}", the inventory has "${own.condition}"`,
      );
    } else if (own.target !== line.target) {
      problems.push(
        `${input.file}: "${line.condition}" reads ${line.target === '' ? 'nothing' : line.target}, the inventory has ${own.target === '' ? 'nothing' : own.target}`,
      );
    }
  }
  for (const [at, line] of code.entries()) {
    if (doc[at] === undefined)
      problems.push(`${input.file}: the inventory line "${line.condition}" is not in the file`);
  }
  return problems;
}
