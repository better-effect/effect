import ts from 'typescript';
import type { Exec, ExecResult, Ports } from '../../src/ports.ts';
import { realPorts } from './project.ts';

export const CURRIED_AIRLOCK_SOURCE = [
  "import { op, airlock } from '@better-effect/core';",
  "class Unavailable extends Error { readonly _tag = 'Unavailable'; }",
  "class Unavailable2 extends Error { readonly _tag = 'Unavailable2'; }",
  'declare function f(signal: AbortSignal): Promise<string>;',
  'export const main = op<{ errors: never }>()(async ({ use }) => {',
  '  return await use(airlock({ classify: () => new Unavailable() })((signal) => f(signal)));',
  '});',
  '',
].join('\n');

export function parseErrors(text: string): readonly string[] {
  const out = ts.transpileModule(text, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  return (out.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

export const NOT_DECLARED_ERROR = (name: string): string =>
  `Argument of type 'Op<string, ${name}, {}>' is not assignable to parameter of type '"use: error not declared: ${name}"'.`;

export function locate(text: string, needle: string): { line: number; column: number } {
  const index = text.indexOf(needle);
  const before = text.slice(0, index).split('\n');
  return { line: before.length, column: (before[before.length - 1] ?? '').length + 1 };
}

export function diagnostic(
  file: string,
  at: { line: number; column: number },
  code: number,
  message: string,
): string {
  return `${file}(${String(at.line)},${String(at.column)}): error TS${String(code)}: ${message}\n`;
}

export function scriptedTsc(outputs: readonly string[]): { ports: Ports; calls: string[][] } {
  const calls: string[][] = [];
  const exec: Exec = {
    run: async (command, args): Promise<ExecResult> => {
      calls.push([command, ...args]);
      const stdout = outputs[Math.min(calls.length - 1, outputs.length - 1)] ?? '';
      return Promise.resolve({ code: stdout === '' ? 0 : 2, stdout, stderr: '' });
    },
  };
  return { ports: { ...realPorts, exec }, calls };
}
