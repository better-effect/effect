import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { isRecord } from '../src/guards.ts';
import { isStringLiteral, sourceFileOf } from './support/airlocks/source-file.ts';
import { typescriptFilesUnder } from './support/files.ts';

const KERNEL_SPECIFIER = '@better-effect/kernel';
const INTERNAL_SPECIFIER = '@better-effect/kernel/internal';

const PLUMBING_RUNTIME: readonly string[] = [
  'ENDING_SINK',
  'FailSignal',
  'HOST_TIMER_LIMIT',
  'JOIN_LIST',
  'MAX_SYNC_DEPTH',
  'NO_ENDINGS_MESSAGE',
  'cancellation',
  'checkMs',
  'combineEndings',
  'detachedSignalOf',
  'endWith',
  'invoke',
  'isAborted',
  'isFailSignal',
  'joinable',
  'linkAbort',
  'monotonicNow',
  'onAborted',
  'reportEnding',
  'resolveContext',
  'restOfWait',
  'retryAfterOf',
  'rethrowDefect',
  'sinkOf',
  'startAbandonable',
  'waitOrAbort',
  'withSink',
  'writeConsoleError',
];

const PLUMBING_TYPES: readonly string[] = [
  'Abandonable',
  'Cancellation',
  'CombinedEnding',
  'EndingContext',
  'EndingKind',
  'EndingRecord',
  'EndingSink',
  'ObservedEnding',
  'ResolvedContext',
  'Work',
];

const KERNEL_DEFAULTS: readonly string[] = [
  'DEFAULT_ATTEMPT',
  'DEFAULT_CLOCK',
  'DEFAULT_DETACH_GRACE',
  'DEFAULT_RANDOM',
  'DEFAULT_SIGNAL',
];

const PLUMBING: readonly string[] = [...PLUMBING_RUNTIME, ...PLUMBING_TYPES];

const ALSO_ON_ROOT: readonly string[] = ['Work'];

const ROOT_FORBIDDEN: readonly string[] = PLUMBING.filter((name) => !ALSO_ON_ROOT.includes(name));

const ROOT_RUNTIME_KEPT: readonly string[] = [
  'AIRLOCK_RETRY_BASE',
  'AIRLOCK_RETRY_FACTOR',
  'AIRLOCK_RETRY_MAX_DELAY',
  'AIRLOCK_RETRY_TIMES',
  'AbandonedWork',
  'DEFAULT_ABANDON_ON_ABORT',
  'DEFAULT_ABANDON_AFTER',
  'DEFAULT_FAKE_CLOCK_START',
  'DEFAULT_ON_EXIT',
  'INVALID_ABANDON_AFTER_MESSAGE',
  'INVALID_ON_EXIT_MESSAGE',
  'NamedError',
  'TimeoutLimitError',
  'airlock',
  'asResult',
  'causeOf',
  'err',
  'fakeClock',
  'isTransient',
  'notImplemented',
  'ok',
  'op',
  'run',
  'scope',
  'settle',
  'unreachable',
  'unwrap',
  'yieldNow',
];

const ROOT_TYPES_KEPT: readonly string[] = [
  'Airlock',
  'AirlockBaseOptions',
  'AirlockOptions',
  'AllOptions',
  'AnyOp',
  'Clock',
  'Deps',
  'DepsOfAll',
  'Err',
  'ErrorOf',
  'FailureClass',
  'FakeClock',
  'FakeClockOptions',
  'HandlerReturn',
  'Handlers',
  'Intersect',
  'MemberOf',
  'NamedErrorConstructor',
  'Ok',
  'Op',
  'OpCollection',
  'OpContext',
  'OpResult',
  'OpSpec',
  'Recovered',
  'Resource',
  'ResourceOptions',
  'Result',
  'ResultsOf',
  'ReturnedDeps',
  'ReturnedError',
  'ReturnedValue',
  'RunArgs',
  'RunContext',
  'Scope',
  'ScopeOptions',
  'SleepOptions',
  'SpawnOptions',
  'SpecDeps',
  'SpecErrors',
  'NameOf',
  'Task',
  'TimeoutOptions',
  'UnknownTags',
  'ValueOf',
  'ValuesOf',
];

const CORE_REMAINING: readonly (readonly [string, readonly string[]])[] = [
  ['recover', ['invoke']],
  ['resource', ['checkMs', 'isAborted', 'reportEnding', 'resolveContext']],
  ['shield', ['reportEnding']],
  ['timeout', ['checkMs', 'endWith', 'invoke', 'reportEnding', 'resolveContext']],
  ['transform', ['invoke']],
];

const RACER_FILES: readonly (readonly [string, readonly string[]])[] = [
  ['all', ['endWith', 'isAborted', 'ObservedEnding']],
  ['race-any', ['endWith', 'isAborted', 'ObservedEnding']],
];

const EXPECTED_ROOT_MAP = {
  '@better-effect/source': './src/index.ts',
  types: './dist/index.d.ts',
  import: './dist/index.js',
  default: './dist/index.js',
};

const EXPECTED_INTERNAL_MAP = {
  '@better-effect/source': './src/internal/index.ts',
  types: './dist/internal/index.d.ts',
  import: './dist/internal/index.js',
  default: './dist/internal/index.js',
};

const EXPECTED_PUBLISH_INTERNAL_MAP = {
  types: './dist/internal/index.d.ts',
  import: './dist/internal/index.js',
  default: './dist/internal/index.js',
};

const KERNEL_FOLDER = new URL('../', import.meta.url);

function readSource(url: URL): ts.SourceFile {
  const text = readFileSync(url, 'utf8');
  return sourceFileOf(fileURLToPath(url), text);
}

function exportedNames(source: ts.SourceFile, typeOnly: boolean): string[] {
  return source.statements
    .filter(ts.isExportDeclaration)
    .flatMap((statement) => {
      const bindings = statement.exportClause;
      if (bindings === undefined || !ts.isNamedExports(bindings)) {
        return [];
      }
      return bindings.elements
        .filter((element) => (statement.isTypeOnly || element.isTypeOnly) === typeOnly)
        .map((element) => element.name.text);
    })
    .toSorted();
}

function importedFrom(source: ts.SourceFile, specifier: string): string[] {
  return source.statements
    .filter(ts.isImportDeclaration)
    .filter(
      (statement) =>
        isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === specifier,
    )
    .flatMap((statement) => {
      const bindings = statement.importClause?.namedBindings;
      if (bindings === undefined || !ts.isNamedImports(bindings)) {
        return [];
      }
      return bindings.elements.map((element) => (element.propertyName ?? element.name).text);
    })
    .toSorted();
}

function child(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function manifestExports(section: 'exports' | 'publishConfig'): unknown {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL('package.json', KERNEL_FOLDER), 'utf8'),
  );
  return section === 'exports'
    ? child(manifest, 'exports')
    : child(child(manifest, 'publishConfig'), 'exports');
}

function packageSources(): string[] {
  const packages = new URL('../../', import.meta.url);
  return readdirSync(packages, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const folder = fileURLToPath(new URL(`${entry.name}/src`, packages));
      return existsSync(folder) ? typescriptFilesUnder(folder) : [];
    });
}

function missingFrom(expected: readonly string[], actual: readonly string[]): string[] {
  return expected.filter((name) => !actual.includes(name));
}

function misplacedImports(file: string, names: readonly string[]): Record<string, string[]> {
  const source = readSource(new URL(`../../core/src/${file}.ts`, import.meta.url));
  return {
    missing: missingFrom(names, importedFrom(source, INTERNAL_SPECIFIER)),
    fromRoot: importedFrom(source, KERNEL_SPECIFIER).filter((name) => names.includes(name)),
  };
}

function sorted(names: readonly string[]): string[] {
  return [...names].toSorted();
}

describe('kernel/entry-points', () => {
  it('[regression] the root entry exports none of the plumbing names', async () => {
    const root = readSource(new URL('src/index.ts', KERNEL_FOLDER));
    const declared = [...exportedNames(root, false), ...exportedNames(root, true)];
    const runtime = Object.keys(await import('../src/index.ts'));
    const present = new Set([...declared, ...runtime]);
    expect(ROOT_FORBIDDEN.filter((name) => present.has(name))).toStrictEqual([]);
  });

  it('[new] the root entry has no re-export from a file under internal', () => {
    const root = readSource(new URL('src/index.ts', KERNEL_FOLDER));
    const fromInternal = root.statements
      .filter(ts.isExportDeclaration)
      .map((statement) => statement.moduleSpecifier)
      .filter((specifier) => specifier !== undefined && isStringLiteral(specifier))
      .map((specifier) => specifier.text)
      .filter((text) => text.includes('/internal/') || text.endsWith('/invoke.ts'));
    expect(fromInternal).toStrictEqual([]);
  });

  it('[KEX-01] the internal entry exports exactly the 28 runtime and 10 type names', async () => {
    const internal = readSource(new URL('src/internal/index.ts', KERNEL_FOLDER));
    expect(sorted(Object.keys(await import('../src/internal/index.ts')))).toStrictEqual(
      sorted(PLUMBING_RUNTIME),
    );
    expect(exportedNames(internal, true)).toStrictEqual(sorted(PLUMBING_TYPES));
    expect(PLUMBING_RUNTIME).toHaveLength(28);
    expect(PLUMBING_TYPES).toHaveLength(10);
  });

  it('[DF-09] the root entry exports the five kernel defaults', async () => {
    const root = await import('../src/index.ts');
    for (const name of KERNEL_DEFAULTS) {
      expect(Object.keys(root)).toContain(name);
    }
  });

  it('[regression] no internal name is exported by both entries', async () => {
    const root = readSource(new URL('src/index.ts', KERNEL_FOLDER));
    const internal = readSource(new URL('src/internal/index.ts', KERNEL_FOLDER));
    const rootNames = [
      ...Object.keys(await import('../src/index.ts')),
      ...exportedNames(root, true),
    ];
    const internalNames = [
      ...Object.keys(await import('../src/internal/index.ts')),
      ...exportedNames(internal, true),
    ];
    expect(
      internalNames.filter((name) => rootNames.includes(name) && !ALSO_ON_ROOT.includes(name)),
    ).toStrictEqual([]);
  });

  it('[regression] every non-plumbing root export from the base remains in the root', async () => {
    const root = readSource(new URL('src/index.ts', KERNEL_FOLDER));
    expect(
      missingFrom(ROOT_RUNTIME_KEPT, Object.keys(await import('../src/index.ts'))),
    ).toStrictEqual([]);
    expect(missingFrom(ROOT_TYPES_KEPT, exportedNames(root, true))).toStrictEqual([]);
  });

  it('[regression] the manifest maps ./internal to its source, types, import and default files', () => {
    expect(child(manifestExports('exports'), './internal')).toStrictEqual(EXPECTED_INTERNAL_MAP);
  });

  it('[regression] the publish map mirrors ./internal without the source condition', () => {
    const published = child(manifestExports('publishConfig'), './internal');
    expect(published).toStrictEqual(EXPECTED_PUBLISH_INTERNAL_MAP);
    expect(isRecord(published) && '@better-effect/source' in published).toBe(false);
  });

  it('[regression] the root entry of the manifest is unchanged', () => {
    expect(child(manifestExports('exports'), '.')).toStrictEqual(EXPECTED_ROOT_MAP);
  });

  it('[new] no source file in packages/*/src imports a plumbing name from the bare kernel specifier', () => {
    const offenders = packageSources().flatMap((file) => {
      const source = readSource(new URL(`file://${file}`));
      return importedFrom(source, KERNEL_SPECIFIER)
        .filter((name) => PLUMBING.includes(name))
        .map((name) => `${file}: ${name}`);
    });
    expect(offenders).toStrictEqual([]);
  });

  it.each(CORE_REMAINING)(
    '[new] %s imports its remaining plumbing from the kernel internal subpath',
    (file, names) => {
      const source = readSource(new URL(`../../core/src/${file}.ts`, import.meta.url));
      expect(missingFrom(names, importedFrom(source, INTERNAL_SPECIFIER))).toStrictEqual([]);
      expect(
        importedFrom(source, KERNEL_SPECIFIER).filter((name) => names.includes(name)),
      ).toStrictEqual([]);
    },
  );

  it.each(RACER_FILES)(
    '[regression] %s imports its remaining plumbing from the kernel internal subpath',
    (file, names) => {
      expect(misplacedImports(file, names)).toStrictEqual({ missing: [], fromRoot: [] });
    },
  );

  it('[KEX-257-1] racer-pool imports its ending plumbing from the kernel internal subpath', () => {
    const names = ['reportEnding', 'EndingKind', 'ObservedEnding'];
    expect(existsSync(new URL('../../core/src/racer-pool.ts', import.meta.url))).toBe(true);
    expect(misplacedImports('racer-pool', names)).toStrictEqual({ missing: [], fromRoot: [] });
  });
});
