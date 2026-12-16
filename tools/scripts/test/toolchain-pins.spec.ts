import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseJson, readText } from '@better-effect/tools-io/script-io';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const ENTRY_PATTERN = /^(\S+)(?: (\S+(?: or newer)?)(?: (.*))?)?$/u;
const SPEC_PATTERN = /^(\d+(?:\.\d+)*?)(\.x)?( or newer)?$/u;
const VERSION_PATTERN = /^\d+(?:\.\d+)*$/u;
const CATALOG_LINE = /^ {2}(?:'([^']+)'|([^\s:']+)): +(?:'([^']+)'|(\S+))\s*$/u;
const TOOLCHAIN_FILE = 'ai-sdlc/repository/setup/toolchain.md';
const MISSING_SECTION = 'toolchain.md has no toolchain heading';
const UNVERSIONED: ReadonlySet<string> = new Set(['@oxlint/plugins']);

interface Workspace {
  readonly catalog: ReadonlyMap<string, string>;
  readonly manifest: unknown;
}

interface Source {
  readonly where: string;
  readonly actual: string | undefined;
}

type SourceList = (workspace: Workspace) => readonly Source[];

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textAt(value: unknown, ...keys: readonly string[]): string | undefined {
  let current = value;
  for (const key of keys) current = isRecord(current) ? current[key] : undefined;
  return typeof current === 'string' ? current : undefined;
}

function stripped(text: string | undefined, prefix: string): string | undefined {
  return text?.startsWith(prefix) === true ? text.slice(prefix.length) : text;
}

const fromCatalog =
  (key: string, prefix = ''): SourceList =>
  (workspace) => [
    { where: `catalog ${key}`, actual: stripped(workspace.catalog.get(key), prefix) },
  ];

const fromManifest =
  (where: string, keys: readonly string[], prefix: string): SourceList =>
  (workspace) => [{ where, actual: stripped(textAt(workspace.manifest, ...keys), prefix) }];

const SOURCES: ReadonlyMap<string, SourceList> = new Map<string, SourceList>([
  [
    'pnpm',
    (workspace) => [
      ...fromManifest('packageManager', ['packageManager'], 'pnpm@')(workspace),
      ...fromManifest('engines.pnpm', ['engines', 'pnpm'], '>=')(workspace),
    ],
  ],
  ['Node', fromManifest('engines.node', ['engines', 'node'], '>=')],
  ['TypeScript gate', fromCatalog('typescript-7', 'npm:typescript@')],
  ['TypeScript API', fromCatalog('typescript')],
  ['nx', (workspace) => [...fromCatalog('nx')(workspace), ...fromCatalog('@nx/js')(workspace)]],
  ['@rslib/core', fromCatalog('@rslib/core')],
  ['@rstest/core', fromCatalog('@rstest/core')],
  ['oxlint', fromCatalog('oxlint')],
  ['oxfmt', fromCatalog('oxfmt')],
  ['@rslint/core', fromCatalog('@rslint/core')],
  ['eslint', fromCatalog('eslint')],
  ['typescript-eslint', fromCatalog('typescript-eslint')],
  ['@oxlint/plugins', fromCatalog('@oxlint/plugins')],
]);

function keyOf(head: string, clause: string): string {
  if (head !== 'TypeScript') return head;
  if (clause.includes('typecheck gate')) return 'TypeScript gate';
  return clause.includes('compiler API') ? 'TypeScript API' : head;
}

function atLeast(actual: readonly number[], floor: readonly number[]): boolean {
  for (const [index, part] of floor.entries()) {
    const have = actual[index] ?? 0;
    if (have !== part) return have > part;
  }
  return true;
}

function satisfies(spec: string, actual: string): boolean | undefined {
  const parsed = SPEC_PATTERN.exec(spec);
  if (parsed === null) return undefined;
  const wanted = (parsed[1] ?? '').split('.').map(Number);
  if (!VERSION_PATTERN.test(actual)) return false;
  const found = actual.split('.').map(Number);
  return parsed[3] === undefined
    ? wanted.every((part, index) => found[index] === part)
    : atLeast(found, wanted);
}

function sectionEntries(agents: string): readonly string[] | undefined {
  const lines = agents.split('\n');
  const start = lines.findIndex((line) => line.startsWith('# Toolchain'));
  if (start === -1) return undefined;
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => /^#{1,6} /u.test(line));
  const body = (end === -1 ? after : after.slice(0, end))
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' ');
  return body.replace(/\.$/u, '').split(' · ');
}

function versionProblems(
  key: string,
  spec: string | undefined,
  sources: readonly Source[],
): string[] {
  const problems: string[] = [];
  for (const source of sources) {
    if (source.actual === undefined) problems.push(`${key}: ${source.where} is missing`);
  }
  if (UNVERSIONED.has(key)) return problems;
  if (spec === undefined || SPEC_PATTERN.exec(spec) === null) {
    return [...problems, `${key}: malformed version "${spec ?? ''}"`];
  }
  for (const source of sources) {
    if (source.actual !== undefined && satisfies(spec, source.actual) !== true) {
      problems.push(`${key}: toolchain.md says ${spec}, ${source.where} is ${source.actual}`);
    }
  }
  return problems;
}

function entryProblems(entry: string, seen: Set<string>, workspace: Workspace): string[] {
  const parsed = ENTRY_PATTERN.exec(entry);
  const key = keyOf(parsed?.[1] ?? '', parsed?.[3] ?? '');
  const sources = SOURCES.get(key);
  if (sources === undefined) return [`${entry}: unknown entry`];
  if (seen.has(key)) return [`${key}: documented twice`];
  seen.add(key);
  return versionProblems(key, parsed?.[2], sources(workspace));
}

function toolchainProblems(agents: string, workspace: Workspace): readonly string[] {
  const entries = sectionEntries(agents);
  if (entries === undefined) return [MISSING_SECTION];
  const seen = new Set<string>();
  const found = entries.flatMap((entry) => entryProblems(entry, seen, workspace));
  for (const key of SOURCES.keys()) {
    if (!seen.has(key)) found.push(`${key}: documented entry is missing`);
  }
  return found;
}

function parseCatalog(yaml: string): ReadonlyMap<string, string> {
  const lines = yaml.split('\n');
  const start = lines.indexOf('catalog:');
  const block = start === -1 ? [] : lines.slice(start + 1);
  const end = block.findIndex((line) => !line.startsWith('  ') && line.trim() !== '');
  const entries = (end === -1 ? block : block.slice(0, end)).flatMap((line): [string, string][] => {
    const match = CATALOG_LINE.exec(line);
    const name = match?.[1] ?? match?.[2];
    const version = match?.[3] ?? match?.[4];
    return name === undefined || version === undefined ? [] : [[name, version]];
  });
  return new Map(entries);
}

async function readRepository(): Promise<{
  readonly agents: string;
  readonly workspace: Workspace;
}> {
  const agents = valueOf(await readText(path.join(ROOT, TOOLCHAIN_FILE), TOOLCHAIN_FILE));
  const yaml = valueOf(
    await readText(path.join(ROOT, 'pnpm-workspace.yaml'), 'pnpm-workspace.yaml'),
  );
  const text = valueOf(await readText(path.join(ROOT, 'package.json'), 'package.json'));
  const manifest = valueOf(await parseJson(text, 'package.json'));
  return { agents, workspace: { catalog: parseCatalog(yaml), manifest } };
}

interface Fixture {
  readonly entries: readonly string[];
  readonly catalog: Readonly<Record<string, string>>;
  readonly manifest: unknown;
}

const BASE: Fixture = {
  entries: [
    'pnpm 12.6.0',
    'Node 24 or newer',
    'TypeScript 7.0.2 (the typecheck gate, package typescript-7)',
    'TypeScript 5.9.3 (the compiler API: typescript-eslint, Nx, rslib)',
    'nx 24.0.6 with @nx/js',
    '@rslib/core 1.0.7',
    '@rstest/core 0.12.6',
    'oxlint 1.95 or newer',
    'oxfmt 0.77',
    '@rslint/core 0.10.x',
    'eslint 10',
    'typescript-eslint 8.74',
    '@oxlint/plugins',
  ],
  catalog: {
    '@nx/js': '24.0.6',
    '@oxlint/plugins': '1.95.0',
    '@rslib/core': '1.0.7',
    '@rslint/core': '0.10.1',
    '@rstest/core': '0.12.6',
    eslint: '10.15.0',
    nx: '24.0.6',
    oxfmt: '0.77.0',
    oxlint: '1.95.0',
    typescript: '5.9.3',
    'typescript-7': 'npm:typescript@7.0.2',
    'typescript-eslint': '8.74.0',
  },
  manifest: { engines: { node: '>=24', pnpm: '>=12.6.0' }, packageManager: 'pnpm@12.6.0' },
};

function agentsText(entries: readonly string[]): string {
  return [
    '# Rules',
    '',
    '# Safety',
    '',
    'bun 1.2.0 · stuff',
    '',
    '# Toolchain (pinned)',
    '',
    `${entries.join(' · ')}.`,
    '',
    '# Other',
    '',
    'bun 1.2.0 · stuff',
    '',
  ].join('\n');
}

function catalogText(catalog: Readonly<Record<string, string>>): string {
  const lines = Object.entries(catalog).map(
    ([name, version]) => `  ${name.startsWith('@') ? `'${name}'` : name}: ${version}`,
  );
  return [
    'packages:',
    "  - 'packages/*'",
    '',
    'catalog:',
    ...lines,
    '',
    'allowBuilds:',
    '  nx: true',
    '',
  ].join('\n');
}

function problemsWith(change: Partial<Fixture>, agents?: string): readonly string[] {
  const fixture = { ...BASE, ...change };
  return toolchainProblems(agents ?? agentsText(fixture.entries), {
    catalog: parseCatalog(catalogText(fixture.catalog)),
    manifest: fixture.manifest,
  });
}

function swapped(from: string, to: string): readonly string[] {
  return BASE.entries.map((entry) => (entry === from ? to : entry));
}

function withoutKey(name: string): Readonly<Record<string, string>> {
  return Object.fromEntries(Object.entries(BASE.catalog).filter(([key]) => key !== name));
}

const BOUNDARIES: readonly (readonly [string, string, boolean])[] = [
  ['0.77.0', '0.77.0', true],
  ['0.77.0', '0.77.1', false],
  ['0.77.0', '0.76.0', false],
  ['0.77.0', '0.77', false],
  ['0.77', '0.77.3', true],
  ['0.77', '0.78.0', false],
  ['0.77', '0.7.0', false],
  ['0.77', '0.770.0', false],
  ['0.10.x', '0.10.1', true],
  ['0.10.x', '0.11.0', false],
  ['0.10.x', '0.1.0', false],
  ['1.95 or newer', '1.95.0', true],
  ['1.95 or newer', '1.100.0', true],
  ['1.95 or newer', '2.0.0', true],
  ['1.95 or newer', '1.94.9', false],
  ['1.95 or newer', '1.9.0', false],
];

describe('toolchain.md toolchain pins', () => {
  it('[TPIN-01] every documented version matches the catalog or the root manifest', async () => {
    const { agents, workspace } = await readRepository();
    expect(toolchainProblems(agents, workspace)).toStrictEqual([]);
  });

  it('[TPIN-02] [regression] documented versions match pins at their exact, abbreviated, x and minimum boundaries', () => {
    expect(problemsWith({})).toStrictEqual([]);
    for (const [spec, actual, accepted] of BOUNDARIES) {
      const found = problemsWith({
        entries: swapped('oxfmt 0.77', `oxfmt ${spec}`),
        catalog: { ...BASE.catalog, oxfmt: actual },
      });
      expect(found).toStrictEqual(
        accepted ? [] : [`oxfmt: toolchain.md says ${spec}, catalog oxfmt is ${actual}`],
      );
    }
    expect(problemsWith({ catalog: { ...BASE.catalog, '@nx/js': '24.0.5' } })).toStrictEqual([
      'nx: toolchain.md says 24.0.6, catalog @nx/js is 24.0.5',
    ]);
    expect(
      problemsWith({
        manifest: { engines: { node: '>=22', pnpm: '>=12.5.0' }, packageManager: 'pnpm@12.7.0' },
      }),
    ).toStrictEqual([
      'pnpm: toolchain.md says 12.6.0, packageManager is 12.7.0',
      'pnpm: toolchain.md says 12.6.0, engines.pnpm is 12.5.0',
      'Node: toolchain.md says 24 or newer, engines.node is 22',
    ]);
  });

  it('[TPIN-03] [regression] a missing, duplicate, unknown or malformed entry is reported', () => {
    expect(problemsWith({}, '# Rules\n\n# Safety\n')).toStrictEqual([MISSING_SECTION]);
    expect(
      problemsWith({ entries: BASE.entries.filter((entry) => entry !== 'eslint 10') }),
    ).toStrictEqual(['eslint: documented entry is missing']);
    expect(problemsWith({ entries: [...BASE.entries, 'oxfmt 0.77'] })).toStrictEqual([
      'oxfmt: documented twice',
    ]);
    expect(problemsWith({ entries: [...BASE.entries, 'bun 1.2.0'] })).toStrictEqual([
      'bun 1.2.0: unknown entry',
    ]);
    expect(problemsWith({ entries: swapped('eslint 10', 'eslint ten') })).toStrictEqual([
      'eslint: malformed version "ten"',
    ]);
    expect(problemsWith({ entries: swapped('oxfmt 0.77', 'oxfmt 0.77.') })).toStrictEqual([
      'oxfmt: malformed version "0.77."',
    ]);
    expect(problemsWith({ entries: swapped('eslint 10', 'eslint') })).toStrictEqual([
      'eslint: malformed version ""',
    ]);
    expect(problemsWith({ catalog: withoutKey('oxfmt') })).toStrictEqual([
      'oxfmt: catalog oxfmt is missing',
    ]);
    expect(problemsWith({ catalog: withoutKey('@oxlint/plugins') })).toStrictEqual([
      '@oxlint/plugins: catalog @oxlint/plugins is missing',
    ]);
    expect(problemsWith({ manifest: {} })).toStrictEqual([
      'pnpm: packageManager is missing',
      'pnpm: engines.pnpm is missing',
      'Node: engines.node is missing',
    ]);
  });

  it('[TPIN-04] the pin entries end at the next heading of any level', () => {
    for (const heading of ['## The shell', '###### Deep']) {
      const agents = agentsText(BASE.entries).replace('# Other', heading);
      expect(problemsWith({}, agents)).toStrictEqual([]);
    }
  });
});
