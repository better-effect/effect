import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NamedError, panic } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { AirlockPlacement } from '../src/airlock-clashes.ts';
import type { CodemodResult } from '../src/codemod.ts';
import type { Ports } from '../src/ports.ts';
import type { AirlockClash } from '../src/report-model.ts';
import { buildReport, renderMarkdown, writeReport } from '../src/report.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import {
  hasFields,
  isListOf,
  isOptional,
  isString,
  isStringList,
  readJson,
} from './support/json-read.ts';
import type { Guarded } from './support/json-read.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';
import { parts } from './support/report-fixtures.ts';
import { HELPER_TEXT, textOf } from './support/strict-project.ts';

const HELPER = 'airlocks/no-retry.ts';
const HEADING = '## Airlock clashes';
const CLASH: AirlockClash = { path: HELPER, inlineFiles: ['src/a.ts', 'src/b.ts'] };
const CLASH_LINE =
  '- airlocks/no-retry.ts already exists and has no usable `noRetryAirlock`. Inline airlocks stay in src/a.ts, src/b.ts. Fix: move these airlocks into an airlock folder by hand. Or rename that file, restore the listed files from git and run the upgrade again.';

class HostileReadError extends NamedError('HostileReadError')<{ readonly message: string }> {}

const refuse = (): never => panic(new HostileReadError({ message: 'hostile read' }));

const isClash = hasFields({ path: isString, inlineFiles: isStringList });
const isReportView = hasFields({
  airlockClashes: isOptional(isListOf(isClash)),
  generated: hasFields({ airlocks: isStringList }),
});
const isRecordView = hasFields({ notes: isStringList, stages: isStringList });

afterAll(cleanupProjects);

const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

function stagesWith(
  airlockPlacement: AirlockPlacement | undefined,
  unreadablePlacement = false,
): Partial<UpgradeStages> {
  const codemod: CodemodResult = {
    passes: 1,
    changedFiles: ['src/a.ts'],
    maxPassesReached: false,
    errors: [],
    applied: [],
    residual: [],
    ...(airlockPlacement === undefined ? {} : { airlockPlacement }),
  };
  if (unreadablePlacement) Object.defineProperty(codemod, 'airlockPlacement', { get: refuse });
  return {
    codemod: async () => Promise.resolve(codemod),
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      }),
    repair: async () =>
      Promise.resolve({
        rounds: 0,
        changedFiles: [],
        remaining: [],
        unknownFailureSites: [],
        exitCode: 0,
      }),
    check: async () =>
      Promise.resolve({
        findings: [],
        warnings: [],
        clean: true,
        progress: { files: 1, filesWithEffect: 0 },
        exitCode: 0,
      }),
  };
}

interface Outcome {
  readonly code: number;
  readonly report: Guarded<typeof isReportView>;
  readonly markdown: string;
  readonly record: Guarded<typeof isRecordView>;
}

async function upgraded(
  placement: AirlockPlacement | undefined,
  unreadablePlacement = false,
): Promise<Outcome> {
  const dir = await makeProject({
    'package.json': JSON.stringify({ name: 'app', engines: { node: '>=20' } }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    'src/a.ts': 'export const a = 1;\n',
    [HELPER]: HELPER_TEXT,
  });
  await mkdir(join(dir, '.git'));
  const code = await valueOfOp(
    upgrade(
      {
        cwd: dir,
        install: false,
        bench: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        importStyle: 'packages',
        allowNodeMismatch: false,
        nodeVersion: 'v24.0.0',
        stages: stagesWith(placement, unreadablePlacement),
      },
      PORTS,
    ),
  );
  const read = async (name: string): Promise<string> =>
    readFile(join(dir, 'be-migration', name), 'utf8');
  return {
    code,
    report: readJson(await read('report.json'), isReportView, 'report.json'),
    markdown: await read('report.md'),
    record: readJson(await read('upgrade.json'), isRecordView, 'upgrade.json'),
  };
}

function hostileClashes(): Readonly<Record<string, readonly AirlockClash[]>> {
  const wrongType = { path: HELPER, inlineFiles: ['src/a.ts'] };
  Reflect.set(wrongType, 'path', 3);
  const inlineFiles = ['src/a.ts'];
  Object.defineProperty(inlineFiles, 0, { enumerable: true, get: refuse });
  return {
    'a throwing proxy': new Proxy<AirlockClash[]>([], { get: refuse }),
    'a throwing getter in the entry': [
      {
        get path(): string {
          return refuse();
        },
        inlineFiles: [],
      },
    ],
    'a throwing getter in inlineFiles': [CLASH, { path: HELPER, inlineFiles }],
    'a wrong type': [CLASH, wrongType],
  };
}

describe('airlock clashes in the migration report', () => {
  it('[ALF-19] the report names the file in the way, the inline files and the fix, after the generated files', () => {
    const report = buildReport(parts({ airlockClashes: [CLASH] }));
    expect(report.airlockClashes).toStrictEqual([CLASH]);
    expect(report.problems).toStrictEqual([]);
    const markdown = renderMarkdown(report);
    expect(markdown).toContain(textOf(HEADING, CLASH_LINE));
    expect(markdown.indexOf(HEADING)).toBeGreaterThan(markdown.indexOf('## Generated'));
    expect(markdown.indexOf(HEADING)).toBeLessThan(markdown.indexOf('## Files'));
  });

  it('[ALF-20] [regression] a report without clashes has no such section and no such field', () => {
    const report = buildReport(parts());
    expect('airlockClashes' in report).toBe(false);
    expect(renderMarkdown(report)).not.toContain(HEADING);
  });

  it('[ALF-34] clash data that cannot be read gives no section, one problem and exit code 7', () => {
    for (const [label, airlockClashes] of Object.entries(hostileClashes())) {
      const report = buildReport(parts({ airlockClashes }));
      expect(report.problems, label).toHaveLength(1);
      expect(report.exitCode, label).toBe(7);
      expect('airlockClashes' in report, label).toBe(false);
      expect(renderMarkdown(report), label).not.toContain(HEADING);
    }
  });

  it('[ALF-41] a getter for the clash field is guarded in report construction and rendering', async () => {
    const hostileParts = parts();
    Object.defineProperty(hostileParts, 'airlockClashes', { get: refuse });
    const report = buildReport(hostileParts);
    expect(report.problems).toHaveLength(1);
    expect(report.exitCode).toBe(7);
    expect('airlockClashes' in report).toBe(false);

    const hostileReport = { ...buildReport(parts()) } as ReturnType<typeof buildReport>;
    Object.defineProperty(hostileReport, 'airlockClashes', { get: refuse });
    expect(renderMarkdown(hostileReport)).not.toContain(HEADING);
    const dir = await makeProject({});
    await valueOfOp(writeReport(dir, hostileReport, realPorts));
    expect(await readFileText(dir, 'be-migration/report.md')).not.toContain(HEADING);
    const json = readJson(
      await readFileText(dir, 'be-migration/report.json'),
      isReportView,
      'report.json',
    );
    expect(json.airlockClashes).toBeUndefined();
  });

  it('[ALF-35] both report files name the same path when a getter changes on each read', async () => {
    const dir = await makeProject({});
    let reads = 0;
    const changing: AirlockClash = {
      get path(): string {
        reads += 1;
        return `airlocks/read-${String(reads)}.ts`;
      },
      inlineFiles: ['src/a.ts'],
    };
    const report = { ...buildReport(parts()), airlockClashes: [changing] };
    await valueOfOp(writeReport(dir, report, realPorts));
    expect(reads).toBe(1);
    const json = readJson(
      await readFileText(dir, 'be-migration/report.json'),
      isReportView,
      'report.json',
    );
    expect(json.airlockClashes).toStrictEqual([
      { path: 'airlocks/read-1.ts', inlineFiles: ['src/a.ts'] },
    ]);
    expect(await readFileText(dir, 'be-migration/report.md')).toContain(
      '- airlocks/read-1.ts already exists',
    );
  });
});

describe('the airlock placement in an upgrade run', () => {
  it(
    '[ALF-21] a written file is listed under Airlocks, a clash is in report.json and a note is in the run record',
    async () => {
      const note = 'codemod: the ESLint config could not be loaded';
      const clash: AirlockClash = { path: 'lib/airlocks/no-retry.ts', inlineFiles: ['lib/b.ts'] };
      const out = await upgraded({ written: [HELPER], clashes: [clash], notes: [note] });
      expect(out.report.generated.airlocks).toStrictEqual([HELPER]);
      expect(out.markdown).toContain(`Airlocks: ${HELPER}`);
      expect(out.report.airlockClashes).toStrictEqual([clash]);
      expect(out.markdown).toContain(HEADING);
      expect(out.record.notes).toContain(note);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[ALF-36] a placement that throws on a read adds one note and no clash, and the run goes on',
    async () => {
      const plain = await upgraded(undefined);
      const hostile = await upgraded(
        new Proxy<AirlockPlacement>({ written: [], clashes: [], notes: [] }, { get: refuse }),
      );
      expect(hostile.record.notes).toHaveLength(plain.record.notes.length + 1);
      expect(hostile.record.stages).toStrictEqual(plain.record.stages);
      expect(hostile.code).toBe(plain.code);
      expect(hostile.report.airlockClashes).toBeUndefined();
      expect(hostile.markdown).not.toContain(HEADING);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[ALF-42] a placement getter on the codemod result is guarded and later stages run', async () => {
    const plain = await upgraded(undefined);
    const hostile = await upgraded(undefined, true);
    expect(hostile.record.notes).toHaveLength(plain.record.notes.length + 1);
    expect(hostile.record.stages).toStrictEqual(plain.record.stages);
    expect(hostile.code).toBe(plain.code);
  });
});
