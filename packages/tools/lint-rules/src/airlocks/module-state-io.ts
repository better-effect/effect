import { pathToFileURL } from 'node:url';
import { inspect, parseArgs } from 'node:util';
import { airlock, err, ok, run } from '@better-effect/core';
import type { Result } from '@better-effect/core';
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
import type { UnknownRecord } from '@better-effect/kernel/guards';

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

function refusal(failed: string, reason: string): Result<never, ScriptIoError> {
  return err(new ScriptIoError({ message: `${failed}: ${reason}` }));
}

function namesIn(made: UnknownRecord, failed: string): Result<PublicExportNames, ScriptIoError> {
  const lists: [string, readonly string[]][] = [];
  for (const [key, value] of Object.entries(made)) {
    const given = `${PUBLIC_EXPORTS_READER} gave ${inspect(value)}`;
    const wanted = `${given}, not a list of names for ${key}`;
    if (!isArray(value)) return refusal(failed, wanted);
    const copy = [...value];
    if (!copy.every(isString)) return refusal(failed, wanted);
    lists.push([key, copy]);
  }
  return ok(Object.fromEntries(lists));
}

function snapshotOf(
  loaded: unknown,
  root: string,
  failed: string,
): Result<PublicExportNames, ScriptIoError> {
  const reader = propertyOf(loaded, PUBLIC_EXPORTS_READER, isFunction);
  if (reader === undefined) {
    return refusal(failed, `it exports no function ${PUBLIC_EXPORTS_READER}`);
  }
  const made: unknown = Reflect.apply(reader, undefined, [root]);
  const prototype: unknown = isRecord(made) ? Object.getPrototypeOf(made) : undefined;
  if (!isRecord(made) || (prototype !== Object.prototype && prototype !== null)) {
    const gave = `${PUBLIC_EXPORTS_READER} gave ${inspect(made)}`;
    return refusal(failed, `${gave}, not a plain record`);
  }
  return namesIn(made, failed);
}

async function loadModule<A>(
  file: string,
  failed: string,
  read: (loaded: unknown) => A,
): Promise<Result<A, ScriptIoError>> {
  const load = airlock({
    classify: (thrown) => new ScriptIoError({ message: `${failed}: ${errorMessage(thrown)}` }),
    retryOnError: false,
  });
  return run(load(async () => read(await import(pathToFileURL(file).href))));
}

export async function loadPublicExports(
  file: string,
  root: string,
): Promise<Result<PublicExportNames, ScriptIoError>> {
  const failed = `could not read the public exports with ${file}`;
  const loaded = await loadModule(file, failed, (module) => snapshotOf(module, root, failed));
  return loaded.kind === 'ok' ? loaded.value : loaded;
}

const SCRIPT_IO = Object.freeze(
  airlock({
    classify: (thrown) => new ScriptIoError({ message: errorMessage(thrown) }),
    retryOnError: false,
  }),
);

export async function loadPlugin(file: string): Promise<Result<unknown, ScriptIoError>> {
  return loadModule(file, `could not load the plugin ${file}`, (loaded) =>
    isRecord(loaded) ? loaded['default'] : undefined,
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
