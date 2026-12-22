import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  buildRegister,
  checkChanges,
  readReportExports,
} from '../../../packages/tools/api-names/src/index.ts';
import type {
  MappingEntry,
  NameChange,
  ReportExports,
} from '../../../packages/tools/api-names/src/index.ts';

const REPORT = (body: string): string => `# API\n\n## Exports\n\n\`\`\`ts\n${body}\n\`\`\`\n`;

const report = (packageName: string, ...exports: string[]): ReportExports => ({
  package: packageName,
  exports,
});

const change = (
  packageName: string,
  from: string,
  to: string | null,
  decision: string,
): NameChange => ({
  package: packageName,
  from,
  to,
  decision,
});

describe('api-names export report reader', () => {
  it('[NR-01] reads exported declarations and aliases once, and ignores imports, comments, members, and text outside TypeScript', () => {
    const names = readReportExports(
      `import { Imported } from 'x';\n// export const Commented = 1;\nexport declare const first: number;\nexport let second: number;\nexport function overloaded(): void;\nexport function overloaded(value: string): void;\nexport class Thing { member: string }\nexport abstract class Base {}\nexport interface Shape { member: string }\nexport type Alias = string;\nexport enum Choice { One }\nexport namespace Group {}\nexport { first };\nexport { second as Renamed };\nexport default plugin;\n`,
    );
    expect(names.toSorted()).toStrictEqual(
      [
        'Base',
        'Choice',
        'Group',
        'Renamed',
        'Shape',
        'Thing',
        'Alias',
        'default',
        'first',
        'overloaded',
        'second',
      ].toSorted(),
    );
    expect(names.filter((name) => name === 'overloaded')).toHaveLength(1);
    expect(
      readReportExports(
        `export const Outside = 1;\n${REPORT('export const Inside = 1;')}\nexport const After = 2;`,
      ),
    ).toStrictEqual(['Inside']);
  });
});

describe('api-names register', () => {
  it('[NR-02] follows rename chains and does not add a cycle name to its own history', () => {
    const changes = [
      change('@better-effect/core', 'A', 'B', 'DL-1'),
      change('@better-effect/core', 'B', 'C', 'DL-2'),
    ];
    const result = buildRegister({
      reports: [report('@better-effect/core', 'C')],
      changes,
      mapping: [],
    });
    expect(result.exports).toContainEqual({
      package: '@better-effect/core',
      name: 'C',
      renamedFrom: ['A', 'B'],
      replaces: [],
      decisions: ['DL-1', 'DL-2'],
    });
    const cycle = buildRegister({
      reports: [report('@better-effect/core', 'A', 'B')],
      changes: [
        change('@better-effect/core', 'A', 'B', 'DL-1'),
        change('@better-effect/core', 'B', 'A', 'DL-2'),
      ],
      mapping: [],
    });
    expect(cycle.exports.every((row) => !row.renamedFrom.includes(row.name))).toBe(true);
  });

  it('[NR-03] records sorted distinct Effect mapping keys for introduced core exports', () => {
    const mapping: readonly MappingEntry[] = [
      { key: 'D-2', target: '@better-effect/core', introduces: ['op'] },
      { key: 'D-1', target: '@better-effect/core', introduces: ['op'] },
      { key: 'D-1', target: '@better-effect/core', introduces: ['op'] },
      { key: 'D-3', target: '@better-effect/cache', introduces: ['op'] },
    ];
    const result = buildRegister({
      reports: [report('@better-effect/core', 'op', 'other')],
      changes: [],
      mapping,
    });
    expect(result.exports.find((row) => row.name === 'op')?.replaces).toStrictEqual(['D-1', 'D-2']);
    expect(result.exports.find((row) => row.name === 'other')?.replaces).toStrictEqual([]);
  });

  it('[NR-04] reports invalid decisions, duplicate sources, present sources, missing targets, and absent packages by row', () => {
    const changes = [
      change('@better-effect/core', 'StillHere', 'Missing', 'bad'),
      change('@better-effect/core', 'StillHere', 'Next', 'DL-2'),
      change('@better-effect/missing', 'Gone', 'Next', 'Q4A'),
    ];
    const findings = checkChanges({
      reports: [report('@better-effect/core', 'StillHere')],
      changes,
    });
    expect(findings).toHaveLength(5);
    expect(findings.map(({ row }) => row)).toStrictEqual([1, 1, 2, 2, 3]);
    expect(findings.map(({ message }) => message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('decision'),
        expect.stringContaining('duplicate'),
        expect.stringContaining('still exports'),
        expect.stringContaining('does not export'),
        expect.stringContaining('no API report'),
      ]),
    );
  });

  it('[NR-05] reads all fifty approved seed rows with the table decisions', () => {
    const source = readFileSync(
      path.resolve(import.meta.dirname, '../../../docs/naming/api-name-changes.json'),
      'utf8',
    );
    const changes: unknown = JSON.parse(source);
    expect(Array.isArray(changes)).toBe(true);
    if (!Array.isArray(changes)) return;
    const expected: NameChange[] = [
      change('@better-effect/cache', 'DEFAULT_SHARE_IN_FLIGHT', 'DEFAULT_MEMO_IN_FLIGHT', 'V-16'),
      ...['BenchOptions', 'ParsedBenchArgs', 'parseBenchArgs', 'runBenchCommand'].map((name) =>
        change('@better-effect/cli', name, null, 'DL-326'),
      ),
      ...['Clock', 'nodeClock'].map((name) => change('@better-effect/cli', name, null, 'DL-289')),
      change('@better-effect/cli', 'UPSTREAM_LATENCY_MS', 'UPSTREAM_LATENCY', 'DL-168'),
      change('@better-effect/core', 'TagOf', 'NameOf', 'DL-335'),
      change('@better-effect/core', 'UseArg', null, '#1967'),
      change('@better-effect/kernel', 'TagOf', 'NameOf', 'DL-335'),
      change('@better-effect/kernel', 'UseArg', null, '#1967'),
      ...[
        'CombinedEnding',
        'DEFAULT_DETACH_GRACE_MS',
        'ENDING_SINK',
        'EndingContext',
        'EndingKind',
        'EndingRecord',
        'EndingSink',
        'FailSignal',
        'HOST_TIMER_LIMIT',
        'JOIN_LIST',
        'NEVER_ABORTED_SIGNAL',
        'NO_ENDINGS_MESSAGE',
        'ObservedEnding',
        'REAL_CLOCK',
        'ResolvedContext',
        'checkMs',
        'combineEndings',
        'detachedSignalOf',
        'endWith',
        'isAborted',
        'isFailSignal',
        'joinable',
        'linkAbort',
        'monotonicNow',
        'reportEnding',
        'resolveContext',
        'restOfWait',
        'rethrowDefect',
        'runReturned',
        'sinkOf',
        'withSink',
      ].map((name) => change('@better-effect/kernel', name, null, 'DL-292')),
      change('@better-effect/lint', 'repoConfigs', null, 'DL-304'),
      ...['Borrowed', 'CheckDefaults', 'Presets'].map((name) =>
        change('@better-effect/lint', name, null, 'DL-265'),
      ),
      change('@better-effect/lint', 'plugin', 'default', 'DL-265'),
      change('@better-effect/lint', 'RuleLevel', 'Severity', 'DL-157'),
      change('@better-effect/wire', 'Wired', 'Wiring', 'DL-221'),
    ];
    expect(changes).toHaveLength(50);
    expect(changes).toStrictEqual(expected);
  });
});
