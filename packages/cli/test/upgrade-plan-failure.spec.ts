import { join } from 'node:path';
import { causeOf, run } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { ExitCode } from '../src/exit-codes.ts';
import { main } from '../src/main.ts';
import { nodeFs } from '../src/node-host.ts';
import type { Io } from '../src/ports.ts';
import { buildReport } from '../src/report.ts';
import { DEFAULT_STAGES, upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { planFailureLine, runPlan } from '../src/upgrade/plan.ts';
import { valueOfOp } from './support/op-value.ts';
import { PIPELINE_TEST_TIMEOUT_MS, cleanupProjects, loadRealPlugin } from './support/project.ts';
import {
  CHANGES,
  FILES,
  PORTS,
  byFile,
  field,
  inCopy,
  optionsFor,
  planOf,
  project,
  realOptions,
  row,
  snapshot,
  withFs,
} from './support/upgrade-plan-fixture.ts';
import type { Project } from './support/upgrade-plan-fixture.ts';

afterAll(cleanupProjects);

interface FailedRun {
  readonly exitCode: number;
  readonly text: string;
}

async function failedPlan(sample: Project, overrides: Partial<UpgradeStages>): Promise<FailedRun> {
  const read: string[] = [];
  const ports = withFs({
    readText: async (path) => {
      read.push(path);
      return nodeFs.readText(path);
    },
  });
  const before = await snapshot(sample);

  const result = await valueOfOp(runPlan(await optionsFor(sample.dir, overrides), ports, 'text'));

  expect(read.filter((path) => /(?:report|upgrade)\.json$/u.test(path))).toStrictEqual([]);
  expect(await snapshot(sample)).toStrictEqual(before);
  return result;
}

const failureText = (reason: string): string => `plan: the run on the copy failed: ${reason}\n`;

type Point = 'copy' | 'first scan' | 'second scan';

interface Cancelled {
  readonly outcome: unknown;
  readonly reason: Error;
  readonly before: unknown;
  readonly after: unknown;
}

async function cancelledAt(point: Point): Promise<Cancelled> {
  const sample = await project();
  const before = await snapshot(sample);
  const controller = cancellation();
  const reason = new Error(`stopped during the ${point}`);
  let reported = false;
  const stopWhen = (hit: boolean): void => {
    if (hit) controller.abort(reason);
  };
  const ports = withFs({
    writeText: async (path, content) => {
      stopWhen(point === 'copy' && inCopy(path));
      return nodeFs.writeText(path, content);
    },
    readText: async (path) => {
      const scanned = point === 'first scan' || (point === 'second scan' && reported);
      stopWhen(scanned && inCopy(path));
      return nodeFs.readText(path);
    },
  });
  const options = await optionsFor(sample.dir, {
    writeReport: async (...args) => {
      const written = await DEFAULT_STAGES.writeReport(...args);
      reported = true;
      return written;
    },
  });

  const result = await run(runPlan(options, ports, 'json', { signal: controller.signal }));

  return {
    outcome: result.kind === 'ok' ? result.value : causeOf(result),
    reason,
    before,
    after: await snapshot(sample),
  };
}

describe('upgrade --plan when the run on the copy fails', () => {
  it(
    '[UPLN-11] UP-10 a preflight refusal keeps its exit code and names its problem on one line',
    async () => {
      const files = Object.fromEntries(
        Object.entries(FILES).filter(([name]) => name !== 'package.json'),
      );
      const sample = await project(files);
      const plain = await project(files);
      const refused = await valueOfOp(upgrade(await realOptions(plain.dir), PORTS));
      const result = await failedPlan(sample, {});
      const before = await snapshot(sample);
      const out: string[] = [];
      const err: string[] = [];
      const io: Io = {
        ...PORTS,
        cwd: sample.dir,
        out: (text) => out.push(text),
        err: (text) => err.push(text),
      };
      const code = await valueOfOp(main(['upgrade', '--plan'], io));

      expect(result).toStrictEqual({
        exitCode: refused,
        text: failureText('package.json was not found in the project root.'),
      });
      expect(code).toBe(refused);
      expect(out).toStrictEqual([]);
      expect(err).toStrictEqual([failureText('package.json was not found in the project root.')]);
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-12] UP-10 a stage that throws ends with exit 7 and its message on one line',
    async () => {
      const result = await failedPlan(await project(), {
        compose: async () => Promise.reject(new Error('compose broke\n  at step two')),
      });

      expect(result).toStrictEqual({
        exitCode: ExitCode.INTERNAL,
        text: failureText('compose broke / at step two'),
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-13] UP-10 a report problem ends with exit 7 and names the problem',
    async () => {
      const result = await failedPlan(await project(), {
        buildReport: (parts) => ({ ...buildReport(parts), problems: ['x', 'y'] }),
      });

      expect(result).toStrictEqual({ exitCode: ExitCode.INTERNAL, text: failureText('x; y') });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-14] UP-10 a refused process start reaches the same line',
    async () => {
      const result = await failedPlan(await project(), {
        codemod: async (options, ports) => {
          await ports.exec.run('npm', ['install'], options.cwd);
          return valueOfOp(runCodemod(options, ports));
        },
      });

      expect(result).toStrictEqual({
        exitCode: ExitCode.INTERNAL,
        text: failureText('plan: refused to start npm'),
      });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-15] UP-10 a copy that cannot be made prints its own message alone and changes nothing',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);

      const result = await valueOfOp(
        runPlan(await optionsFor(sample.dir), withFs({ realpath: undefined }), 'text'),
      );

      expect(result).toStrictEqual({
        exitCode: ExitCode.INTERNAL,
        text: 'plan: cannot confirm containment: the file system has no realpath\n',
      });
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[UPLN-16] UP-10 a failure without a recorded reason names the exit code', () => {
    expect(planFailureLine(ExitCode.INTERNAL, undefined)).toBe(
      'plan: the run on the copy failed: exit code 7',
    );
  });

  it('[UPLN-17] UP-10 a reason of several lines becomes one line and keeps every word', () => {
    const reason = ' first  \r\n second\n\tthird\u2028fourth\n';

    expect(planFailureLine(ExitCode.INTERNAL, reason)).toBe(
      'plan: the run on the copy failed: first / second / third / fourth',
    );
  });

  it(
    '[UPLN-19] UP-10 a cancellation while copying or scanning keeps its reason and drops the copy',
    async () => {
      const points: readonly Point[] = ['copy', 'first scan', 'second scan'];
      for (const point of points) {
        const { outcome, reason, before, after } = await cancelledAt(point);

        expect(outcome, point).toBe(reason);
        expect(after, point).toStrictEqual(before);
      }

      const sample = await project();
      const before = await snapshot(sample);
      const controller = cancellation();
      const reason = new Error('stopped during compose');
      const stages: string[] = [];
      const copies: string[] = [];
      const ports = withFs({
        createDir: async (path) => {
          copies.push(path);
          return nodeFs.createDir?.(path) ?? Promise.resolve(false);
        },
      });
      const options = await optionsFor(sample.dir, {
        compose: async () => {
          stages.push('compose');
          controller.abort(reason);
          return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
        },
        generate: async () => {
          stages.push('generate');
          return Promise.resolve([]);
        },
      });
      const outcome = await run(runPlan(options, ports, 'json', { signal: controller.signal }));

      expect(outcome.kind === 'ok' ? outcome.value : causeOf(outcome)).toBe(reason);
      expect(stages).toStrictEqual(['compose']);
      expect(copies.some(inCopy)).toBe(true);
      expect(await Promise.all(copies.map(async (path) => nodeFs.exists(path)))).toStrictEqual(
        copies.map(() => false),
      );
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-20] UP-10 a read that fails after the writes gives its message alone, and a retry works',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);
      let reported = false;
      const ports = withFs({
        readText: async (path) =>
          reported && inCopy(path) && path.endsWith('other.ts')
            ? Promise.reject(new Error('read broke'))
            : nodeFs.readText(path),
      });
      const options = await optionsFor(sample.dir, {
        writeReport: async (...args) => {
          const written = await DEFAULT_STAGES.writeReport(...args);
          reported = true;
          return written;
        },
      });

      const failed = await valueOfOp(runPlan(options, ports, 'text'));

      expect(failed).toStrictEqual({ exitCode: ExitCode.INTERNAL, text: 'read broke\n' });
      expect(await snapshot(sample)).toStrictEqual(before);
      const { exitCode, plan } = await planOf(await optionsFor(sample.dir));
      expect(exitCode).toBe(0);
      expect(field(plan, 'files')).toStrictEqual(CHANGES);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[UPLN-21] UP-02 two previews of one project at once do not see each other',
    async () => {
      const sample = await project();
      const before = await snapshot(sample);

      const plugin = await loadRealPlugin();
      const one = await optionsFor(sample.dir, {
        codemod: async (input, ports) => {
          const result = await valueOfOp(runCodemod({ ...input, plugin }, ports));
          await ports.fs.remove(join(input.cwd, 'src', 'other.ts'));
          return result;
        },
      });
      const other = await optionsFor(sample.dir);

      const [first, second] = await Promise.all([planOf(one), planOf(other)]);

      expect(first.exitCode).toBe(0);
      expect(second.exitCode).toBe(0);
      expect(field(first.plan, 'files')).toStrictEqual(
        byFile([...CHANGES, row('src/other.ts', 'removed')]),
      );
      expect(field(second.plan, 'files')).toStrictEqual(CHANGES);
      expect(await snapshot(sample)).toStrictEqual(before);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
