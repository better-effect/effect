import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import { isNumber, isRecord, isString } from '@better-effect/kernel/guards';
import { DEFAULT_TOOL_WORKER } from '@better-effect/zf-model';
import type { ToolWorkerConfig } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { HOST } from '../src/airlocks/exec-call.ts';
import { execOf } from '../src/exec-of.ts';
import { toolWorkers } from '../src/tool-worker.ts';
import type { ToolWorkers } from '../src/tool-worker.ts';
import { until } from './exec-kit.ts';

const TEST_MS = 120_000;
const CALL_MS = 60_000;
const TOOL = `
import { existsSync, readFileSync } from 'node:fs';
globalThis.jobs = (globalThis.jobs ?? 0) + 1;
const [kind] = process.argv.slice(2);
if (kind === 'hang') setInterval(() => undefined, 1000);
else if (kind === 'die') process.kill(process.pid, 'SIGKILL');
else {
  const leaked = process.env.LEAK ?? 'none';
  process.env.LEAK = 'left by ' + process.cwd();
  const answer = readFileSync('answer.txt', 'utf8').trim();
  console.log(JSON.stringify({ pid: process.pid, cwd: process.cwd(), answer, jobs: globalThis.jobs, leaked, own: process.env.OWN ?? 'none' }));
  console.error('note ' + answer);
  if (kind === 'throw') throw new Error('the tool broke');
  process.exit(existsSync('red') ? 3 : 0);
}
`;

interface Said {
  readonly pid: number;
  readonly cwd: string;
  readonly answer: string;
  readonly jobs: number;
  readonly leaked: string;
  readonly own: string;
}

function isSaid(value: unknown): value is Said {
  return isRecord(value) && isString(value['answer']) && isNumber(value['pid']);
}

function saidOf(text: string): Said {
  const value: unknown = JSON.parse(text);
  return isSaid(value) ? value : unreachable(`the tool said ${text}`);
}

const base = { PATH: process.env['PATH'], HOME: process.env['HOME'] };

describe('the long-lived tool worker with real processes: unit tests generated from this BDD description: Given a tool and two trees, When jobs of both trees go through the workers, Then a second job of a tree uses the process of the first with new modules, new variables and the present files (TLW-01), no job of a tree sees the process, the folder, the files, the variables or the result of the other tree, also when their jobs run at the same time (TLW-02), the code and both outputs are those of a fresh process (TLW-03), a time limit ends the process and the next job gets a new one (TLW-04), a process that dies gives the job to a fresh process (TLW-05), a job count and a memory bound end the process (TLW-06), more jobs than workers and another command use a fresh process (TLW-07), and an idle worker ends (TLW-08)', () => {
  let folder = '';
  let workers: ToolWorkers | undefined;

  beforeEach(() => {
    folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'tool-worker-')));
    for (const tree of ['a', 'b']) {
      mkdirSync(path.join(folder, tree));
      writeFileSync(path.join(folder, tree, 'answer.txt'), `answer of ${tree}`);
    }
    writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}');
    writeFileSync(path.join(folder, 'rstest.js'), TOOL);
  });
  afterEach(() => {
    workers?.close();
    rmSync(folder, { recursive: true, force: true });
  });

  const inputOf = (tree: string, more: Partial<ExecInput> = {}, kind = 'say'): ExecInput => ({
    command: 'node',
    args: [path.join(folder, 'rstest.js'), kind],
    cwd: path.join(folder, tree),
    timeout: CALL_MS,
    heavy: true,
    ...more,
  });
  const kitOf = (config: Partial<ToolWorkerConfig> = {}) => {
    const fresh: ExecInput[] = [];
    const plain = execOf(base);
    const made = toolWorkers({ ...DEFAULT_TOOL_WORKER, ...config }, { host: HOST, base });
    workers = made;
    const exec = made.exec((input) => {
      fresh.push(input);
      return plain(input);
    });
    const say = async (input: ExecInput) => {
      const ended = await run(exec(input));
      if (ended.kind !== 'ok') return {};
      return { said: saidOf(ended.value.stdout), output: ended.value };
    };
    return { made, exec, fresh, say };
  };

  it(
    '[TLW-01] a second job of a tree uses the same process, with new modules, new variables and the present files (valid)',
    async () => {
      const { say, fresh } = kitOf();
      const first = await say(inputOf('a', { env: { OWN: 'first' } }));
      writeFileSync(path.join(folder, 'a', 'answer.txt'), 'changed');
      const second = await say(inputOf('a'));
      expect(second.said?.pid).toBe(first.said?.pid);
      expect(first.said).toMatchObject({ answer: 'answer of a', jobs: 1, own: 'first' });
      expect(second.said).toMatchObject({ answer: 'changed', jobs: 1, own: 'none' });
      expect(second.said?.leaked).toBe('none');
      expect(fresh).toStrictEqual([]);
    },
    TEST_MS,
  );

  it(
    '[TLW-02] nothing of one tree is in the answer of the other tree, also side by side (invalid)',
    async () => {
      const { say } = kitOf();
      writeFileSync(path.join(folder, 'a', 'red'), '');
      const order = ['a', 'b', 'a', 'b', 'b', 'a'];
      const answers = [
        ...(await Promise.all(order.map(async (tree) => say(inputOf(tree))))),
        await say(inputOf('a')),
        await say(inputOf('b')),
      ];
      for (const [at, tree] of [...order, 'a', 'b'].entries()) {
        const { said, output } = answers[at] ?? {};
        expect(said).toMatchObject({
          cwd: path.join(folder, tree),
          answer: `answer of ${tree}`,
          jobs: 1,
          leaked: 'none',
        });
        expect(output?.code).toBe(tree === 'a' ? 3 : 0);
        expect(output?.stderr).toBe(`note answer of ${tree}\n`);
      }
      const pidsOf = (tree: string): readonly number[] =>
        answers.flatMap(({ said }) => (said?.answer.endsWith(tree) === true ? [said.pid] : []));
      const ofB = pidsOf('b');
      expect(pidsOf('a').filter((pid) => ofB.includes(pid))).toStrictEqual([]);
    },
    TEST_MS,
  );

  it(
    '[TLW-03] a tool that throws gives the code of a fresh process and names the error (exceptional)',
    async () => {
      const { say } = kitOf();
      const { output } = await say(inputOf('a', {}, 'throw'));
      expect(output?.code).toBe(1);
      expect(output?.stderr).toContain('the tool broke');
    },
    TEST_MS,
  );

  it(
    '[TLW-04] a job over its time limit fails, its process ends and the next job gets a new one (exceptional)',
    async () => {
      const { exec, say, made } = kitOf();
      const before = await say(inputOf('a'));
      const late = await run(exec(inputOf('a', { timeout: 1500 }, 'hang')));
      expect(late.kind === 'failure' && late.error.reason).toBe('timeout');
      expect(made.count()).toBe(0);
      const after = await say(inputOf('a'));
      expect(after.said?.pid).not.toBe(before.said?.pid);
    },
    TEST_MS,
  );

  it(
    '[TLW-05] a process that dies gives its job to a fresh process (exceptional)',
    async () => {
      const { exec, fresh, made } = kitOf();
      await run(exec(inputOf('a', {}, 'die')));
      expect(fresh).toHaveLength(1);
      expect(made.count()).toBe(0);
    },
    TEST_MS,
  );

  it(
    '[TLW-06] the job count and the memory bound end the process after its job (invalid)',
    async () => {
      for (const bound of [{ maxJobs: 1 }, { maxMemoryMb: 1 }]) {
        const { say, made } = kitOf(bound);
        expect((await say(inputOf('a'))).said?.answer).toBe('answer of a');
        expect(made.count()).toBe(0);
      }
    },
    TEST_MS,
  );

  it(
    '[TLW-07] a job over the worker count, a job with a log file and another tool use a fresh process (invalid)',
    async () => {
      const { say, exec, fresh } = kitOf({ most: 1 });
      const both = await Promise.all([say(inputOf('a')), say(inputOf('b'))]);
      expect(both.map(({ said }) => said?.answer)).toStrictEqual(['answer of a', 'answer of b']);
      expect(fresh).toHaveLength(1);
      await run(exec(inputOf('a', { heavy: false })));
      await run(exec({ command: 'true', args: [], cwd: folder, timeout: CALL_MS, heavy: true }));
      expect(fresh).toHaveLength(3);
    },
    TEST_MS,
  );

  it(
    '[TLW-08] a worker with no job ends after its idle time (valid)',
    async () => {
      const { say, made } = kitOf({ idleSeconds: 1 });
      await say(inputOf('a'));
      expect(made.count()).toBe(1);
      expect(await until(() => made.count() === 0)).toBe(true);
    },
    TEST_MS,
  );
});
