import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from '@rstest/core';

const KERNEL_ROOT = new URL('..', import.meta.url).pathname;
const PROBE = join(KERNEL_ROOT, 'test', 'fixtures', 'live-probe.ts');
const PACKED_REGISTRY_IMPORT = {
  development: './dist/internal/live-registry.js',
  default: './dist/internal/live-registry-off.js',
};
const PUBLISHED_EXPORTS = {
  '.': {
    types: './dist/index.d.ts',
    import: './dist/index.js',
    default: './dist/index.js',
  },
  './internal': {
    types: './dist/internal/index.d.ts',
    import: './dist/internal/index.js',
    default: './dist/internal/index.js',
  },
  './guards': {
    types: './dist/guards.d.ts',
    import: './dist/guards.js',
    default: './dist/guards.js',
  },
  './package.json': './package.json',
};

interface ProbeOutput {
  readonly snapshots: readonly unknown[];
  readonly results: readonly unknown[];
  readonly extra?: unknown;
  readonly resolved?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isProbeOutput(value: unknown): value is ProbeOutput {
  return isRecord(value) && Array.isArray(value['snapshots']) && Array.isArray(value['results']);
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function keysOf(value: unknown): readonly string[] {
  return isRecord(value) ? Object.keys(value) : [];
}

function recordsOf(value: unknown): readonly unknown[] {
  const records = field(value, 'records');
  return Array.isArray(records) ? records : [];
}

function numericKey(value: unknown): unknown {
  expect(typeof value).toBe('number');
  return value;
}

function probe(scenario: string, development = true): ProbeOutput {
  const conditions = development
    ? ['--conditions=development', '--conditions=@better-effect/source']
    : ['--conditions=@better-effect/source'];
  const child = spawnSync(process.execPath, [...conditions, PROBE, scenario], {
    cwd: KERNEL_ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
  expect(child.status, child.stderr).toBe(0);
  const parsed: unknown = JSON.parse(child.stdout.trim());
  expect(isProbeOutput(parsed)).toBe(true);
  return isProbeOutput(parsed) ? parsed : { snapshots: [], results: [] };
}

describe('the development live registry', () => {
  it('[LVR-01] records a waiting outer op and its running child', () => {
    const output = probe('01');
    const records = recordsOf(output.snapshots[0]);
    expect(records).toHaveLength(2);
    expect(records.map((record) => field(record, 'name'))).toStrictEqual(['outer', 'inner']);
    expect(field(records[0], 'state')).toBe('waiting');
    expect(field(records[0], 'parent')).toBeUndefined();
    expect(field(records[0], 'parentName')).toBeUndefined();
    expect(field(records[1], 'parent')).toBe(numericKey(field(records[0], 'id')));
    expect(field(records[1], 'parentName')).toBe('outer');
    const now = Date.now();
    for (const record of records) {
      const startedAt = field(record, 'startedAt');
      expect(typeof startedAt).toBe('number');
      expect(Number.isFinite(startedAt)).toBe(true);
      if (typeof startedAt === 'number') expect(startedAt).toBeLessThanOrEqual(now);
    }
  });

  it('[LVR-02] removes records after every ending', () => {
    const output = probe('02');
    expect(output.results.map((result) => field(result, 'kind'))).toStrictEqual([
      'ok',
      'failure',
      'defect',
      'aborted',
      'defect',
    ]);
    expect(output.snapshots.map((snapshot) => field(snapshot, 'records'))).toStrictEqual([
      [],
      [],
      [],
      [],
      [],
    ]);
  });

  it('[LVR-03] distinguishes concurrent calls with the same name', () => {
    const output = probe('03');
    const records = recordsOf(output.snapshots[0]);
    expect(records).toHaveLength(2);
    expect(records.map((record) => field(record, 'name'))).toStrictEqual(['slow', 'slow']);
    expect(numericKey(field(records[0], 'id'))).not.toBe(numericKey(field(records[1], 'id')));
    expect(recordsOf(output.snapshots[1])).toStrictEqual([]);
  });

  it('[LVR-04] marks an aborted op as settling until its body ends', () => {
    const output = probe('04');
    const records = recordsOf(output.snapshots[0]);
    expect(field(records[0], 'state')).toBe('settling');
    expect(field(records[0], 'abortReason')).toBe('stop');
    expect(recordsOf(output.snapshots[1])).toStrictEqual([]);
  });

  it('[LVR-05] records scope spawned children under their caller', () => {
    const output = probe('05');
    const records = recordsOf(output.snapshots[0]);
    expect(records).toHaveLength(3);
    expect(records.map((record) => field(record, 'name'))).toStrictEqual(['outer', 'a', 'b']);
    const outerKey = numericKey(field(records[0], 'id'));
    for (const child of records.slice(1)) {
      expect(field(child, 'parent')).toBe(outerKey);
      expect(field(child, 'parentName')).toBe('outer');
    }
    expect(recordsOf(output.snapshots[1])).toStrictEqual([]);
  });

  it('[LVR-06] leaves the registry empty without the development condition', () => {
    const development = probe('06');
    const output = probe('06', false);
    expect(output.snapshots.every((snapshot) => recordsOf(snapshot).length === 0)).toBe(true);
    expect(output.results).toStrictEqual(development.results);
    expect(output.resolved).toMatch(/live-registry-off\.ts$/u);
  });

  it('[LVR-07] packs only the published development and default imports', () => {
    const directory = mkdtempSync(join(tmpdir(), 'live-registry-'));
    try {
      const packed = spawnSync('pnpm', ['pack', '--pack-destination', directory], {
        cwd: KERNEL_ROOT,
        encoding: 'utf8',
      });
      expect(packed.status, packed.stderr).toBe(0);
      const tarball = resolve(directory, packed.stdout.trim().split('\n').at(-1) ?? '');
      const manifestProcess = spawnSync('tar', ['-xzf', tarball, '-O', 'package/package.json'], {
        encoding: 'utf8',
      });
      expect(manifestProcess.status, manifestProcess.stderr).toBe(0);
      const manifest: unknown = JSON.parse(manifestProcess.stdout);
      const imports = field(manifest, 'imports');
      const registryImport = field(imports, '#live-registry');
      expect(registryImport).toStrictEqual(PACKED_REGISTRY_IMPORT);
      expect(keysOf(registryImport)).toStrictEqual(['development', 'default']);
      expect(field(manifest, 'exports')).toStrictEqual(PUBLISHED_EXPORTS);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('[LVR-08] returns frozen snapshots that stay unchanged', () => {
    const output = probe('08');
    expect(output.snapshots).toHaveLength(4);
    expect(
      output.snapshots.every(
        (snapshot) =>
          field(snapshot, 'frozenArray') === true && field(snapshot, 'frozenRecords') === true,
      ),
    ).toBe(true);
    const first = recordsOf(output.snapshots[0]);
    expect(first.map((record) => field(record, 'name'))).toStrictEqual(['outer', 'inner']);
    expect(field(first[0], 'state')).toBe('waiting');
    expect(field(first[1], 'state')).toBe('running');
    const third = recordsOf(output.snapshots[2]);
    expect(third.map((record) => field(record, 'name'))).toStrictEqual(['outer']);
    expect(field(third[0], 'state')).toBe('running');
    expect(recordsOf(output.snapshots[3])).toStrictEqual([]);
    expect(field(output.extra, 'sameArray')).toBe(false);
    expect(field(output.extra, 'frozenArray')).toBe(true);
    expect(field(output.extra, 'frozenRecord')).toBe(true);
    expect(field(output.extra, 'jsonStable')).toBe(true);
  });

  it('[LVR-09] tracks a child invoked through a run hook once', () => {
    const output = probe('09');
    const records = recordsOf(output.snapshots[0]);
    expect(records).toHaveLength(2);
    expect(records.map((record) => field(record, 'name'))).toStrictEqual(['nested', 'inner']);
    expect(field(records[1], 'parent')).toBe(numericKey(field(records[0], 'id')));
    expect(recordsOf(output.snapshots[1])).toStrictEqual([]);
  });

  it('[LVR-10] keeps an already aborted call out of the registry', () => {
    const output = probe('10');
    expect(recordsOf(output.snapshots[0])).toStrictEqual([]);
    expect(field(output.results[0], 'kind')).toBe('aborted');
  });

  it('[LVR-11] reads hostile signal getters once and contains their throws', () => {
    const output = probe('11');
    expect(field(output.extra, 'reads')).toStrictEqual([
      { aborted: 1, reason: 0 },
      { aborted: 1, reason: 0 },
      { aborted: 1, reason: 1 },
      { aborted: 1, reason: 1 },
    ]);
    expect(output.snapshots).toHaveLength(5);
    const active = output.snapshots.slice(0, 4).map(recordsOf);
    expect(active.map((records) => records.length)).toStrictEqual([1, 1, 1, 1]);
    expect(active.map((records) => field(records[0], 'state'))).toStrictEqual([
      'running',
      'running',
      'settling',
      'settling',
    ]);
    for (const records of active) expect(field(records[0], 'abortReason')).toBeUndefined();
    expect(output.results).toHaveLength(1);
    expect(field(output.results[0], 'kind')).toBe('ok');
    expect(recordsOf(output.snapshots[4])).toStrictEqual([]);
  });

  it('[LVR-12] copies a changing abort reason once per snapshot', () => {
    const output = probe('12');
    expect(field(output.extra, 'reads')).toStrictEqual([
      { aborted: 1, reason: 1 },
      { aborted: 1, reason: 1 },
    ]);
    expect(field(recordsOf(output.snapshots[0])[0], 'abortReason')).toBe('reason-1');
    expect(field(recordsOf(output.snapshots[1])[0], 'abortReason')).toBe('reason-2');
    expect(field(output.extra, 'jsonStable')).toBe(true);
    expect(field(output.results[0], 'kind')).toBe('ok');
    expect(recordsOf(output.snapshots[2])).toStrictEqual([]);
  });

  it('[LVR-13] keeps a detached child under its parent after the parent ends', () => {
    const output = probe('13');
    expect(field(output.results[0], 'kind')).toBe('ok');
    const records = recordsOf(output.snapshots[0]);
    expect(records).toHaveLength(1);
    expect(field(records[0], 'name')).toBe('child');
    expect(field(records[0], 'parent')).toBe(numericKey(field(output.extra, 'outerKey')));
    expect(field(records[0], 'parentName')).toBe('outer');
    expect(recordsOf(output.snapshots[1])).toStrictEqual([]);
  });
});
