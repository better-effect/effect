import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  HOST_NAMES,
  effectiveRules,
  fingerprint,
  normalizeEntry,
  rulesFromBlocks,
} from './support/effective-rules.ts';
import type { Fingerprint, HostName } from './support/effective-rules.ts';

const SAMPLE_COUNT = 13;
const BASELINE_FILE = path.resolve(import.meta.dirname, 'fixtures/root-config-baseline.json');

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toFingerprint = (value: unknown): readonly Fingerprint[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const parts: readonly unknown[] = value;
  const [count, digest] = parts;
  return typeof count === 'number' && typeof digest === 'string' ? [{ count, digest }] : [];
};

const baselineOf = (host: HostName): ReadonlyMap<string, Fingerprint> => {
  const parsed: unknown = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  const forHost = isRecord(parsed) ? parsed[host] : undefined;
  const entries = isRecord(forHost) ? Object.entries(forHost) : [];
  return new Map(
    entries.flatMap(([file, value]) =>
      toFingerprint(value).map((found): [string, Fingerprint] => [file, found]),
    ),
  );
};

describe('[repo-config-baseline][DL-219] the root configs keep their effective rules', () => {
  it('[RC-20][regression] each host reports the baseline rule count and digest for every sample file', async () => {
    const mismatches: string[] = [];
    for (const host of HOST_NAMES) {
      const baseline = baselineOf(host);
      expect(baseline.size, host).toBeGreaterThan(0);
      for (const [file, expected] of baseline) {
        const actual = fingerprint(await effectiveRules(host, file));
        if (actual.count !== expected.count || actual.digest !== expected.digest) {
          mismatches.push(
            `${host} ${file}: ${String(expected.count)} rules, now ${String(actual.count)}`,
          );
        }
      }
    }
    expect(mismatches).toStrictEqual([]);
  });

  it('[RC-20][regression] every host has a baseline for the same sample files', () => {
    const [first, ...others] = HOST_NAMES.map((host) => [...baselineOf(host).keys()].sort());
    expect(first?.length).toBe(SAMPLE_COUNT);
    for (const files of others) {
      expect(files).toStrictEqual(first);
    }
  });

  it('[RC-21] a changed rule level or option changes the digest, and the order of the rules does not', () => {
    const base = fingerprint({ alpha: 'error', beta: ['warn', { max: 8 }] });
    expect(fingerprint({ beta: ['warn', { max: 8 }], alpha: 'error' })).toStrictEqual(base);
    expect(fingerprint({ alpha: 'warn', beta: ['warn', { max: 8 }] }).digest).not.toBe(base.digest);
    expect(fingerprint({ alpha: 'error', beta: ['warn', { max: 9 }] }).digest).not.toBe(
      base.digest,
    );
    expect(fingerprint({ alpha: 'error', beta: ['warn', { max: 8 }], gamma: 'off' })).toStrictEqual(
      base,
    );
    expect(base.count).toBe(2);
  });

  it('[RC-21] levels written as words, numbers and oxlint words mean the same', () => {
    expect(normalizeEntry(2)).toBe('error');
    expect(normalizeEntry('deny')).toBe('error');
    expect(normalizeEntry([1, { x: 1 }])).toStrictEqual(['warn', { x: 1 }]);
    expect(normalizeEntry(0)).toBeUndefined();
    expect(normalizeEntry('allow')).toBeUndefined();
    expect(normalizeEntry('verbose')).toBeUndefined();
  });

  it('[RC-22] a file that no block names gets only the rules of the blocks without files', () => {
    const blocks = [
      { rules: { alpha: 'error' } },
      { files: ['src/**/*.ts'], rules: { beta: 'error' } },
      { files: ['docs/**'], rules: { alpha: 'off', gamma: 'warn' } },
    ];
    expect(rulesFromBlocks(blocks, 'tools/a.ts')).toStrictEqual({ alpha: 'error' });
    expect(rulesFromBlocks(blocks, 'src/a.ts')).toStrictEqual({ alpha: 'error', beta: 'error' });
    expect(rulesFromBlocks(blocks, 'docs/a.ts')).toStrictEqual({ gamma: 'warn' });
    expect(rulesFromBlocks([], 'src/a.ts')).toStrictEqual({});
  });
});
