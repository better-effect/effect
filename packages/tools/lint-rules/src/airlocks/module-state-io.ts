import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { airlock, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import { errorMessage, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';

export const NO_FILE_REASONS: readonly string[] = Object.freeze([
  'file-not-found',
  'all-matched-files-ignored',
]);
export interface ModuleStateFlags {
  readonly root: string;
  readonly fix: boolean;
  readonly files: readonly string[];
  readonly plugin: string | undefined;
  readonly glob: string | undefined;
  readonly ignores: readonly string[];
  readonly publicExports?: string | undefined;
}

export type PublicExportNames = Readonly<Record<string, readonly string[]>>;

export const loadPublicExports: (
  file: string,
  root: string,
) => Promise<Result<PublicExportNames, ScriptIoError>> = notImplemented;

const SCRIPT_IO = Object.freeze(
  airlock({
    classify: (thrown) => new ScriptIoError({ message: errorMessage(thrown) }),
    retryOnError: false,
  }),
);

export async function loadPlugin(file: string): Promise<Result<unknown, ScriptIoError>> {
  const load = airlock({
    classify: (thrown) =>
      new ScriptIoError({ message: `could not load the plugin ${file}: ${errorMessage(thrown)}` }),
    retryOnError: false,
  });
  return run(
    load(async () => {
      const loaded: unknown = await import(pathToFileURL(file).href);
      return isRecord(loaded) ? loaded['default'] : undefined;
    }),
  );
}

export async function lintFiles(
  root: string,
  config: readonly Linter.Config[],
  patterns: string | readonly string[],
  fix?: ESLint.Options['fix'],
): Promise<Result<readonly ESLint.LintResult[], ScriptIoError>> {
  const named = [patterns].flat();
  const lint = airlock({
    classify: (thrown) => {
      const reason =
        thrown instanceof Error ? propertyOf(thrown, 'messageTemplate', isString) : undefined;
      const message =
        reason !== undefined && NO_FILE_REASONS.includes(reason)
          ? `no file to read: ${named.join(', ')} below ${root}`
          : errorMessage(thrown);
      return new ScriptIoError({ message });
    },
    retryOnError: false,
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
  return run(SCRIPT_IO(async () => ESLint.outputFixes([...results])));
}

export async function readFlags(
  args: readonly string[],
  defaultRoot: string,
): Promise<Result<ModuleStateFlags, ScriptIoError>> {
  return run(
    SCRIPT_IO(() => {
      const { values, positionals } = parseArgs({
        args: [...args],
        options: {
          root: { type: 'string', default: defaultRoot },
          fix: { type: 'boolean', default: false },
          plugin: { type: 'string' },
          glob: { type: 'string' },
          ignore: { type: 'string', multiple: true },
        },
        allowPositionals: true,
      });
      return {
        root: values.root,
        fix: values.fix,
        files: positionals,
        plugin: values.plugin,
        glob: values.glob,
        ignores: values.ignore ?? [],
      };
    }),
  );
}
