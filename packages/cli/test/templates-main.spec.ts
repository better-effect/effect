import { afterAll, afterEach, describe, expect, it } from '@rstest/core';
import { generateModules } from '../src/generate.ts';
import { CLI_VERSION } from '../src/upgrade/run.ts';
import {
  cleanupProjects,
  FIXTURE_TSCONFIG,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { isRecord } from './support/json-read.ts';
import {
  children,
  mainTemplate,
  MAIN_ID,
  NO_LISTENERS,
  PACKAGES_STYLE,
  project,
  probe,
  runHung,
  typecheck,
} from './support/templates-main-run.ts';
import { MISSING, TSC_ERROR } from './support/templates-main-programs.ts';

const IMPORT = "import { runMain } from '../airlocks/main.ts';\nexport const m = runMain;\n";
const CASE_TIMEOUT = 60_000;
const HUNG_LIMIT = 10_000;

afterEach(() => {
  for (const child of children) child.kill('SIGKILL');
  children.clear();
});

afterAll(cleanupProjects);

describe('templates-main', () => {
  it(
    '[PM-01] an import of airlocks/main.ts with no file writes it; an existing file is left alone',
    async () => {
      const dir = await makeProject({ 'src/a.ts': IMPORT });
      const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
      expect(result).toStrictEqual([{ module: MAIN_ID, path: MAIN_ID, status: 'written' }]);
      expect(await readFileText(dir, MAIN_ID)).toBe(
        `// better-effect template ${MAIN_ID} ${CLI_VERSION}\n${mainTemplate().text(PACKAGES_STYLE)}`,
      );
      const mine = await makeProject({ 'src/a.ts': IMPORT, [MAIN_ID]: '// mine\n' });
      const again = await generateModules(await projectInfo(mine), ['src/a.ts'], realPorts);
      expect(again).toStrictEqual([{ module: MAIN_ID, path: MAIN_ID, status: 'present' }]);
      expect(await readFileText(mine, MAIN_ID)).toBe('// mine\n');
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-02] the template and the programs that call it type-check under strict',
    async () => {
      const checked = await typecheck(await project());
      expect(checked.output).toBe('');
      expect(checked.code).toBe(0);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-03] a missing or unknown exit-code name and missing deps are compile errors',
    async () => {
      const parsedBase: unknown = JSON.parse(FIXTURE_TSCONFIG);
      const base = isRecord(parsedBase) ? parsedBase : {};
      const dir = await makeProject({
        'tsconfig.json': JSON.stringify({ ...base, include: ['airlocks', 'missing.ts'] }),
        'missing.ts': MISSING,
        'package.json': '{"type":"module"}',
        [MAIN_ID]: mainTemplate().text(PACKAGES_STYLE),
      });
      await linkWorkspace(dir, ['core']);
      const { output } = await typecheck(dir);
      const errors = [...output.matchAll(TSC_ERROR)];
      expect(errors.map(([, file, line, code]) => [file, Number(line), code])).toStrictEqual([
        ['missing.ts', 9, 'TS2741'],
        ['missing.ts', 10, 'TS2353'],
        ['missing.ts', 11, 'TS1360'],
        ['missing.ts', 12, 'TS2554'],
      ]);
      expect(errors[0]?.[4]).toContain('Busy');
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-04] an ok run resolves 0 and sets process.exitCode to 0',
    async () => {
      const { ok } = await probe();
      expect([ok.code, ok.exitCode]).toStrictEqual([0, 0]);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-05] a mapped failure gets its code; an unmapped or unnamed failure and a defect get 1',
    async () => {
      const result = await probe();
      expect([result.config.code, result.config.exitCode]).toStrictEqual([78, 78]);
      expect(result.busy.code).toBe(75);
      expect([result.unmapped.code, result.nameless.code, result.broken.code]).toStrictEqual([
        1, 1, 1,
      ]);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-06] the default report prints a failure or a defect once; false prints nothing; a function gets the final result once',
    async () => {
      const result = await probe();
      expect(
        [result.config, result.unmapped, result.nameless, result.broken].map((run) => run.printed),
      ).toStrictEqual([1, 1, 1, 1]);
      expect([result.ok.printed, result.term.printed]).toStrictEqual([0, 0]);
      expect([result.silentFailure.printed, result.silentDefect.printed]).toStrictEqual([0, 0]);
      expect([result.custom.code, result.custom.printed]).toStrictEqual([75, 0]);
      expect(result.reportedFailure).toStrictEqual(['failure']);
      expect(result.reportedFinal).toStrictEqual(['defect']);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-07] by default SIGINT and SIGTERM are listened to only during the run and give 130 and 143',
    async () => {
      const { term, interrupt } = await probe();
      for (const stop of [term, interrupt]) {
        expect(stop.during).toStrictEqual({ sigint: 1, sigterm: 1, sighup: 0 });
        expect(stop.after).toStrictEqual(NO_LISTENERS);
      }
      expect([term.code, interrupt.code]).toStrictEqual([143, 130]);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-08] a signals option replaces the default set, and SIGHUP gives 129',
    async () => {
      const { hangup } = await probe();
      expect(hangup.during).toStrictEqual({ sigint: 0, sigterm: 0, sighup: 1 });
      expect(hangup.after).toStrictEqual(NO_LISTENERS);
      expect(hangup.code).toBe(129);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-09] a signal aborts the run, the run ends, onShutdown runs, the deps are disposed, then runMain resolves',
    async () => {
      const result = await probe();
      expect(result.order).toStrictEqual([
        'aborted',
        'run-ended',
        'shutdown',
        'disposed',
        'resolved',
      ]);
      expect(result.orderCode).toBe(143);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-10] a throwing onShutdown or disposal gives 1, and the deps are still disposed after a throwing hook',
    async () => {
      const result = await probe();
      expect([result.hookThrows, result.disposeThrows]).toStrictEqual([1, 1]);
      expect(result.disposedAfterHook).toBe(true);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-11] exitTimeout ends a hung disposal with exit code 1, also when the report throws',
    async () => {
      const dir = await project();
      for (const args of [[], ['throw']]) {
        const ended = await runHung(dir, args);
        expect(ended.overran, 'the forced exit did not happen: the child was killed').toBe(false);
        expect([ended.code, ended.signal]).toStrictEqual([1, null]);
        expect(ended.stdout).toBe('reported\n');
        expect(ended.elapsed).toBeLessThan(HUNG_LIMIT);
      }
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-12] [regression] an exitTimeout outside the timer range rejects with a RangeError before any listener',
    async () => {
      const { badTimeouts } = await probe();
      expect(badTimeouts).toHaveLength(4);
      for (const [index, value] of ['-1', 'NaN', 'Infinity', '2147483648'].entries()) {
        const rejected = badTimeouts[index];
        expect(rejected?.name).toBe('RangeError');
        expect(rejected?.message).toBe(
          `exitTimeout must be a finite number of ms from 0 to 2147483647, got ${value}`,
        );
        expect([rejected?.during, rejected?.after]).toStrictEqual([NO_LISTENERS, NO_LISTENERS]);
      }
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-13] the defaults and limits are exported constants',
    async () => {
      expect((await probe()).constants).toStrictEqual({
        signals: ['SIGINT', 'SIGTERM'],
        exitTimeout: 10_000,
        maxExitTimeout: 2_147_483_647,
        maxExitCode: 255,
      });
    },
    CASE_TIMEOUT,
  );

  it('[PM-14] [regression] the template names onShutdown and never onExit', () => {
    for (const importStyle of ['packages', 'kit'] as const) {
      const text = mainTemplate().text({ importStyle, extension: '.ts' });
      expect(text).toContain('onShutdown');
      expect(text).not.toContain('onExit');
    }
  });

  it(
    '[PM-15] the longest exitTimeout is cleared when the shutdown ends and raises no timer warning',
    async () => {
      const result = await probe();
      expect(result.longBound).toBe(0);
      expect(result.timersAfter).toBe(result.timersBefore);
      expect(result.warnings).not.toContain('TimeoutOverflowWarning');
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-16] a throwing report gives 1 and the thrown value is printed once',
    async () => {
      const result = await probe();
      for (const run of [result.okReportThrows, result.failureReportThrows]) {
        expect([run.code, run.exitCode]).toStrictEqual([1, 1]);
        expect([run.printed, run.printedThrown]).toStrictEqual([1, 1]);
      }
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-17] [regression] an exit code that is not an integer from 0 to 255 rejects before the op starts; 0 and 255 are accepted',
    async () => {
      const result = await probe();
      expect(result.badCodes).toHaveLength(2);
      for (const [index, value] of ['1.5', '256'].entries()) {
        const rejected = result.badCodes[index];
        expect(rejected?.name).toBe('RangeError');
        expect(rejected?.message).toBe(
          `exitCode.ConfigError must be an integer from 0 to 255, got ${value}`,
        );
        expect([rejected?.during, rejected?.after]).toStrictEqual([NO_LISTENERS, NO_LISTENERS]);
      }
      expect(result.sentinelRan).toBe(false);
      expect([result.lowest, result.highest]).toStrictEqual([0, 255]);
    },
    CASE_TIMEOUT,
  );
});
