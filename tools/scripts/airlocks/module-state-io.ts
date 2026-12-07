import { parseArgs } from 'node:util';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { ScriptIoError } from '../script-io-error.ts';

export const NO_FILE_REASONS: readonly string[] = Object.freeze([
  'file-not-found',
  'all-matched-files-ignored',
]);

function messageOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

function reasonOf(thrown: unknown): unknown {
  return thrown instanceof Error ? Reflect.get(thrown, 'messageTemplate') : undefined;
}

const failing = (message: (thrown: unknown) => string): Airlock<ScriptIoError> =>
  airlock({
    classify: (thrown) => new ScriptIoError({ message: message(thrown) }),
    retryOnError: false,
  });

export async function lintFiles(
  root: string,
  config: readonly Linter.Config[],
  glob: string,
): Promise<Result<readonly ESLint.LintResult[], ScriptIoError>> {
  const lint = failing((thrown) => {
    const reason = reasonOf(thrown);
    return typeof reason === 'string' && NO_FILE_REASONS.includes(reason)
      ? `no file to read: ${glob} below ${root}`
      : messageOf(thrown);
  });
  return run(
    lint(async () =>
      new ESLint({
        cwd: root,
        overrideConfigFile: true,
        overrideConfig: [...config],
      }).lintFiles([glob]),
    ),
  );
}

export async function readFlags(
  args: readonly string[],
  defaultRoot: string,
): Promise<Result<{ readonly root: string }, ScriptIoError>> {
  const read = failing(messageOf);
  return run(
    read(() => {
      const { values } = parseArgs({
        args: [...args],
        options: { root: { type: 'string', default: defaultRoot } },
      });
      return { root: values.root };
    }),
  );
}
