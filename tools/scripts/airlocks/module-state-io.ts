import { parseArgs } from 'node:util';
import { airlock, run } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { errorMessage } from '@better-effect/kernel/guards';

export const NO_FILE_REASONS: readonly string[] = Object.freeze([
  'file-not-found',
  'all-matched-files-ignored',
]);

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
  patterns: string | readonly string[],
  fix?: ESLint.Options['fix'],
): Promise<Result<readonly ESLint.LintResult[], ScriptIoError>> {
  const named = [patterns].flat();
  const lint = failing((thrown) => {
    const reason = reasonOf(thrown);
    return typeof reason === 'string' && NO_FILE_REASONS.includes(reason)
      ? `no file to read: ${named.join(', ')} below ${root}`
      : errorMessage(thrown);
  });
  return run(
    lint(async () =>
      new ESLint({
        cwd: root,
        overrideConfigFile: true,
        overrideConfig: [...config],
        ...(fix === undefined ? {} : { fix }),
      }).lintFiles(named),
    ),
  );
}

export async function writeFixes(
  results: readonly ESLint.LintResult[],
): Promise<Result<void, ScriptIoError>> {
  const write = failing(errorMessage);
  return run(write(async () => ESLint.outputFixes([...results])));
}

export async function readFlags(
  args: readonly string[],
  defaultRoot: string,
): Promise<
  Result<
    { readonly root: string; readonly fix: boolean; readonly files: readonly string[] },
    ScriptIoError
  >
> {
  const read = failing(errorMessage);
  return run(
    read(() => {
      const { values, positionals } = parseArgs({
        args: [...args],
        options: {
          root: { type: 'string', default: defaultRoot },
          fix: { type: 'boolean', default: false },
        },
        allowPositionals: true,
      });
      return { root: values.root, fix: values.fix, files: positionals };
    }),
  );
}
