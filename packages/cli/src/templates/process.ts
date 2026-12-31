import type { Template } from '../generate.ts';
import { importLines } from './imports.ts';

function moduleBody(): string {
  return String.raw`/** A command failure carries the executable, observed exit status, stderr and native cause. */
export class CommandFailed extends NamedError('CommandFailed')<{
  readonly file: string;
  readonly exitCode: number | null;
  readonly stderr: string;
  readonly cause: unknown;
}> {
  readonly transient = false;
}

function commandFailure(file: string, thrown: unknown): CommandFailed {
  let exitCode: number | null = null;
  let stderr = '';
  if (thrown instanceof Error) {
    if ('code' in thrown) {
      const code: unknown = thrown.code;
      if (typeof code === 'number') exitCode = code;
    }
    if ('stderr' in thrown) {
      const output: unknown = thrown.stderr;
      if (typeof output === 'string') stderr = output;
    }
  }
  return new CommandFailed({ file, exitCode, stderr, cause: thrown });
}

function runCommand(
  file: string,
  args: readonly string[],
  signal: AbortSignal,
): Promise<{ readonly stdout: string; readonly stderr: string }> {
  const pending = execFileAsync(file, [...args], {
    encoding: 'utf8',
    shell: false,
    signal,
  });
  const closed = Promise.withResolvers<void>();
  pending.child.once('close', () => closed.resolve());
  return pending.finally(() => closed.promise);
}

/** Runs one executable with literal arguments and returns both UTF-8 output streams. */
export function exec(file: string, args: readonly string[]): Op<{
  readonly stdout: string;
  readonly stderr: string;
}, CommandFailed> {
  const command = airlock({
    classify: (thrown) => commandFailure(file, thrown),
    retryOnError: false,
  });
  return op<{ errors: CommandFailed }>('process.exec')(async (context) => {
    const operation = command((signal) => runCommand(file, args, signal));
    return context.use(operation);
  });
}`;
}

export const processTemplate: Template = Object.freeze<Template>({
  path: 'airlocks/process.ts',
  text: ({ importStyle }) => {
    const imports = importLines(importStyle, [
      { from: 'core', values: ['NamedError', 'airlock', 'op'], types: ['Op'] },
    ]).join('\n');
    return `${imports}
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

${moduleBody()}`;
  },
});
