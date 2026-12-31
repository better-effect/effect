import { pathToFileURL } from 'node:url';
import { inspect, parseArgs } from 'node:util';
import { airlock, err, ok, run } from '@better-effect/core';
import type { Err, Result } from '@better-effect/core';
import { ESLint } from 'eslint';
import type { Linter } from 'eslint';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import {
  errorMessage,
  isArray,
  isFunction,
  isRecord,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';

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
  readonly publicExports: string | undefined;
}

export type PublicExportNames = Readonly<Record<string, readonly string[]>>;

export const PUBLIC_EXPORTS_READER = 'publicExportsOf';

function snapshotOf(
  loaded: unknown,
  root: string,
  failed: string,
): Result<PublicExportNames, ScriptIoError> {
  const refused = (reason: string): Err<ScriptIoError> =>
    err(new ScriptIoError({ message: `${failed} ${reason}` }));
  const reader = propertyOf(loaded, PUBLIC_EXPORTS_READER, isFunction);
  if (reader === undefined) return refused(`it exports no function ${PUBLIC_EXPORTS_READER}`);
  const given: unknown = Reflect.apply(reader, undefined, [root]);
  const gave = `${PUBLIC_EXPORTS_READER} gave`;
  const prototype: unknown = isRecord(given) ? Object.getPrototypeOf(given) : undefined;
  if (!isRecord(given) || (prototype !== Object.prototype && prototype !== null)) {
    return refused(`${gave} ${inspect(given)}, not a plain record`);
  }
  const entries: (readonly [string, readonly string[]])[] = [];
  for (const key of Object.keys(given)) {
    const list = given[key];
    const copy: readonly unknown[] = isArray(list) ? [...list] : [undefined];
    if (!copy.every(isString)) {
      return refused(`${gave} ${inspect(list)}, not a list of names for ${key}`);
    }
    entries.push([key, copy]);
  }
  return ok(Object.fromEntries(entries));
}

export async function loadPublicExports(
  file: string,
  root: string,
): Promise<Result<PublicExportNames, ScriptIoError>> {
  const failed = `could not read the public exports with ${file}:`;
  const load = airlock({
    classify: (thrown) => new ScriptIoError({ message: `${failed} ${errorMessage(thrown)}` }),
    retryOnError: false,
  });
  const read = await run(
    load(async () => {
      const loaded: unknown = await import(pathToFileURL(file).href);
      return snapshotOf(loaded, root, failed);
    }),
  );
  return read.kind === 'ok' ? read.value : read;
}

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
          'public-exports': { type: 'string' },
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
        publicExports: values['public-exports'],
      };
    }),
  );
}
