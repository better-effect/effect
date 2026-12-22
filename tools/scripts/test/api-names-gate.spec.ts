import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { gitSync } from '@better-effect/tools-io/git';
import { run } from '../../../packages/tools/api-names/src/index.ts';
import type {
  MappingEntry,
  NameChange,
  RunOptions,
} from '../../../packages/tools/api-names/src/index.ts';

const roots: string[] = [];
const PACKAGE = '@better-effect/P';
const REPORT_PATH = 'packages/p/etc/p.api.md';
const REPORT = (name: string): string =>
  `# API\n\n## Exports\n\n\`\`\`ts\nexport declare const ${name}: string;\n\`\`\`\n`;
const changes = (rows: readonly NameChange[]): string => `${JSON.stringify(rows, null, 2)}\n`;
const register = (exports: readonly unknown[] = []): string =>
  `${JSON.stringify({ version: 1, exports, removed: [] }, null, 2)}\n`;

function write(root: string, file: string, text: string): void {
  const target = path.join(root, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
}

function git(root: string, args: readonly string[]): string {
  const result = gitSync(root, [
    '-c',
    'user.name=api-names-test',
    '-c',
    'user.email=api-names@example.invalid',
    '-c',
    'commit.gpgsign=false',
    ...args,
  ]);
  if (result.kind === 'ok') return result.value.trim();
  assert.fail(result.kind === 'failure' ? result.error.message : 'git command defect');
}

function repository(
  baseReport: string | undefined,
  headReport: string,
  rows: readonly NameChange[] = [],
): string {
  const root = mkdtempSync(path.join(tmpdir(), 'api-names-'));
  roots.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  write(root, 'docs/naming/api-name-changes.json', changes([]));
  write(root, 'docs/naming/api-names.json', register());
  write(root, 'packages/p/package.json', JSON.stringify({ name: PACKAGE }));
  if (baseReport !== undefined) write(root, REPORT_PATH, baseReport);
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', 'test: base']);
  git(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  write(root, REPORT_PATH, headReport);
  write(root, 'docs/naming/api-name-changes.json', changes(rows));
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '-m', 'test: head']);
  return root;
}

function options(
  root: string,
  args: readonly string[] = [],
  environment: RunOptions['environment'] = {},
): RunOptions {
  const mapping: readonly MappingEntry[] = [];
  return { root, args, environment, mapping };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('api-names gate', () => {
  it('[NA-01] fails when an export disappears without a change row', async () => {
    const root = repository(REPORT('X'), REPORT('Y'));
    const result = await run(options(root));
    expect(result.code).toBe(1);
    expect(result.err.join('\n')).toContain(`${PACKAGE} X`);
    expect(result.err.join('\n')).toContain('docs/naming/api-name-changes.json');
  });

  it('[NA-02] passes a renamed export with a current register', async () => {
    const row: NameChange = { package: PACKAGE, from: 'X', to: 'Y', decision: 'DL-1' };
    const root = repository(REPORT('X'), REPORT('Y'), [row]);
    await run({ ...options(root, ['--write']), mapping: [] });
    expect((await run(options(root))).code).toBe(0);
  });

  it('[NA-03] writes a removed row with its decision and passes the gate', async () => {
    const root = repository(REPORT('X'), REPORT('Y'), [
      { package: PACKAGE, from: 'X', to: null, decision: 'DL-1' },
    ]);
    await run(options(root, ['--write']));
    const result = await run(options(root));
    expect(result.code).toBe(0);
    expect(result.out.join('\n')).toContain('register current');
    expect(
      JSON.parse(readFileSync(path.join(root, 'docs/naming/api-names.json'), 'utf8')),
    ).toMatchObject({
      removed: [{ package: PACKAGE, name: 'X', decisions: ['DL-1'] }],
    });
  });

  it('[NA-04] names a stale register and its write command, then accepts the generated register', async () => {
    const row: NameChange = { package: PACKAGE, from: 'X', to: 'Y', decision: 'DL-1' };
    const root = repository(REPORT('X'), REPORT('Y'), [row]);
    writeFileSync(
      path.join(root, 'docs/naming/api-names.json'),
      register([{ package: PACKAGE, name: 'wrong' }]),
    );
    const stale = await run(options(root));
    expect(stale.code).toBe(1);
    expect(stale.err.join('\n')).toContain('docs/naming/api-names.json');
    expect(stale.err.join('\n')).toContain('pnpm nx run tools:api-names-write');
    await run(options(root, ['--write']));
    expect((await run(options(root))).code).toBe(0);
  });

  it('[NA-05] reports an unavailable base and names API_NAMES_BASE', async () => {
    const root = repository(REPORT('X'), REPORT('X'));
    const result = await run(options(root, [], { API_NAMES_BASE: 'missing-ref' }));
    expect(result.code).toBe(2);
    expect(result.err.join('\n')).toContain('missing-ref');
    expect(result.err.join('\n')).toContain('API_NAMES_BASE');
  });

  it('[NA-06] accepts a package with no report on the comparison base', async () => {
    const root = repository(undefined, REPORT('Y'));
    expect((await run(options(root))).code).toBe(0);
  });
});
