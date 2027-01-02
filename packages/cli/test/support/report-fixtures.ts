import type { MappingRow, ReportParts, SiteInput } from '../../src/report-model.ts';

export const MAPPING: Readonly<Record<string, MappingRow>> = {
  'Effect.sleep': {
    group: 'MG-01',
    outcome: 'exact',
    confidence: 'high',
    semantics: [],
    decisions: [],
    row: { id: 'packages/effect/Effect#sleep', ref: 'C08:10' },
  },
  'Effect.timeoutOrElse': {
    group: 'MG-07',
    outcome: 'inferred',
    confidence: 'medium',
    semantics: ['SP-04'],
    decisions: ['D-05'],
    row: { id: 'packages/effect/Effect#timeoutOrElse', ref: 'C08:20' },
  },
  'Effect.runFork': {
    group: 'MG-13',
    outcome: 'defaulted',
    confidence: 'low',
    semantics: [],
    decisions: ['D-41'],
    row: { id: 'packages/effect/Effect#runFork', ref: 'C08:30' },
  },
};

export const SLEEP: SiteInput = {
  file: 'src/a.ts',
  line: 3,
  column: 5,
  from: { module: 'Effect', name: 'sleep' },
  to: { kind: 'better-effect', module: '@better-effect/core', name: 'sleep' },
  key: 'Effect.sleep',
};
export const TIMEOUT: SiteInput = {
  file: 'src/a.ts',
  line: 9,
  column: 1,
  from: { module: 'Effect', name: 'timeoutOrElse' },
  to: { kind: 'airlock', module: 'airlocks/http.ts' },
  key: 'Effect.timeoutOrElse',
};
export const FORK: SiteInput = {
  file: 'src/b.ts',
  line: 2,
  column: 1,
  from: { module: 'Effect', name: 'runFork' },
  to: { kind: 'native' },
  key: 'Effect.runFork',
  fallback: { kind: 'F1', reason: 'no equivalent runtime' },
};

export function parts(overrides: Partial<ReportParts> = {}): ReportParts {
  return {
    tool: { version: '0.1.0', mappingsHash: 'abc123' },
    startedAt: '2026-11-30T10:00:00.000Z',
    finishedAt: '2026-11-30T10:00:05.000Z',
    mode: 'default',
    configHash: 'cfg1',
    project: { root: '/p', tsconfig: 'tsconfig.json', gitBefore: 'aaa111' },
    files: [
      { file: 'src/a.ts', sha256Before: 'a0', sha256After: 'a1' },
      { file: 'src/b.ts', sha256Before: 'b0', sha256After: 'b0' },
      { file: 'src/c.ts', sha256Before: 'c0', sha256After: 'c0' },
    ],
    sites: [FORK, TIMEOUT, SLEEP],
    mapping: MAPPING,
    dependencies: {
      added: [
        {
          name: '@better-effect/core',
          version: '1.0.0',
          licence: 'MIT',
          published: '2026-11-01',
          dev: false,
          area: 'core',
          sites: 2,
          verifiedAt: '2026-11-30T09:59:00.000Z',
          effectFree: true,
        },
      ],
      removed: [{ name: 'effect', version: '4.1.4' }],
    },
    generated: { airlocks: ['airlocks/http.ts'], helpers: [] },
    repairRounds: 1,
    check: {
      findings: [],
      warnings: [],
      clean: true,
      progress: { files: 3, filesWithEffect: 0 },
      exitCode: 0,
    },
    ...overrides,
  };
}
