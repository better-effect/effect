import type { InvalidCase } from '../harness.ts';
import { reportAt } from './cases.ts';

export const lines = (...rows: readonly string[]): string => rows.join('\n');

export const FILENAME = 'src/sample.ts';
export const IMPORTS = "import { ManagedRuntime } from 'effect';";
export const CREATED = 'ManagedRuntime.make(layer)';
export const WIRE = "wire(layer, { onBuildFailure: 'keep' })";
export const MAKE = `const rt = ${CREATED};`;
export const WIRED = `const rt = ${WIRE};`;
export const FACTORY = `const build = () => ${CREATED};`;
export const WIRED_FACTORY = `const build = () => ${WIRE};`;

interface Wrapped {
  readonly operand: string;
  readonly line: number;
  readonly spec?: string;
  readonly options?: string;
  readonly capture?: string;
}

export const wrapped = ({ operand, line, spec = '', options = '', capture }: Wrapped): string => {
  const inner = `op${spec}('sample_L${String(line)}')(async ({ use }) => use(provide(${capture ?? operand}, await use(rt))))`;
  const target = capture === undefined ? inner : `((${capture}) => ${inner})(${operand})`;
  return `run(${target}, {}${options})`;
};

export const bothRuns = (call: Wrapped): readonly string[] => [
  `unwrap(await ${wrapped(call)});`,
  `await ${wrapped({ ...call, line: call.line + 1 })};`,
];

export const bothCalls = (args: string, handle = 'rt'): readonly string[] => [
  `await ${handle}.runPromise(${args});`,
  `await ${handle}.runPromiseExit(${args});`,
];

export const rewritten = (
  name: string,
  source: readonly string[],
  output: readonly string[],
  column = 12,
): InvalidCase => ({
  name,
  filename: FILENAME,
  code: lines(IMPORTS, ...source),
  errors: [reportAt('autoManagedRuntime', 2, column)],
  output: lines(IMPORTS, ...output),
});
