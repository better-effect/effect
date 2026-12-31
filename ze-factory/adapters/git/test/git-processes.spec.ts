import { describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { gitPort } from '../src/index.ts';

const ROOT = '/work/main';
const FOLDER_A = '/work/wt-a';
const FOLDER_B = '/work/wt-b';

function listing(...rows: readonly string[]): string {
  return [
    'COMMAND   PID   USER   FD   TYPE DEVICE SIZE/OFF   NODE NAME',
    ...rows.map((row) => `node ${row.replace(' ', '  octo  cwd    DIR   1,18      128      3 ')}`),
    '',
  ].join('\n');
}

const SNAPSHOT = listing(`11 ${FOLDER_A}`, `12 ${FOLDER_A}/sub`, `21 ${FOLDER_B}`, '31 /elsewhere');

interface Probe {
  readonly lsof: ExecInput[];
  readonly ps: ExecInput[];
  readonly flight: { current: number; peak: number };
}

interface Answers {
  readonly lsof: () => ExecOutput;
  readonly ps?: (pid: string) => ExecOutput;
}

const NO_PROCESS: ExecOutput = { code: 1, stdout: '', stderr: '' };

function execOf(probe: Probe, answers: Answers): Exec {
  return (input: ExecInput) =>
    op<{ errors: ExecError }>('fake-exec')(async (ctx) => {
      const isLsof = input.command === 'lsof';
      (isLsof ? probe.lsof : probe.ps).push(input);
      probe.flight.current += 1;
      probe.flight.peak = Math.max(probe.flight.peak, probe.flight.current);
      await ctx.sleep(15);
      probe.flight.current -= 1;
      const pid = input.args.at(-1) ?? '';
      return isLsof ? answers.lsof() : (answers.ps?.(pid) ?? NO_PROCESS);
    });
}

function portOf(exec: Exec): ReturnType<typeof gitPort> {
  return gitPort({ mainClone: ROOT, exec });
}

function probeOf(): Probe {
  return { lsof: [], ps: [], flight: { current: 0, peak: 0 } };
}

function good(stdout: string): ExecOutput {
  return { code: 0, stdout, stderr: '' };
}

function valueOf(result: {
  readonly kind: string;
  readonly value?: unknown;
  readonly error?: { readonly message: string };
}): unknown {
  if (result.kind === 'ok') return result.value;
  return result.kind === 'failure' ? (result.error?.message ?? 'failure') : result.kind;
}

function psOf(pid: string): ExecOutput {
  if (pid === '51') return good('node alive\n');
  return pid === '52' ? NO_PROCESS : { code: 2, stdout: '', stderr: 'ps: broken' };
}

describe('git processes: unit tests generated from this BDD description: Given many slots that ask which processes hold a worktree as their working folder, When the port lists the processes, Then callers that arrive together share one lsof listing and each filters its own folder (ZGO-01), a caller that arrives with nothing running gets a fresh listing and never an old one (ZGO-02), the command lines are read side by side in the order of the listing (ZGO-03), a failing lsof fails the call and the next call works again (ZGO-04), a process that ps no longer knows is dropped and one that ps cannot read is kept (ZGO-05), a folder without a process costs no ps (ZGO-06), a panic leaves no stuck flight (ZGO-07) and the listing keeps its program, arguments and folder (ZGO-08), and one listing answers for every folder of a pass, or fails the pass call (ZGO-09, ZGO-10)', () => {
  it('[ZGO-01] four callers for two folders cost at most two lsof runs, and each gets the processes of its folder (valid)', async () => {
    const probe = probeOf();
    const port = portOf(
      execOf(probe, { lsof: () => good(SNAPSHOT), ps: (pid) => good(`node job-${pid}\n`) }),
    );
    const results = await Promise.all(
      [FOLDER_A, FOLDER_B, FOLDER_A, FOLDER_B].map(async (folder) => run(port.processesIn(folder))),
    );
    expect(probe.lsof.length).toBeLessThanOrEqual(2);
    expect(probe.lsof.length).toBeGreaterThanOrEqual(1);
    const both = [
      { pid: 11, command: 'node job-11' },
      { pid: 12, command: 'node job-12' },
    ];
    const one = [{ pid: 21, command: 'node job-21' }];
    expect(results.map((result) => valueOf(result))).toStrictEqual([both, one, both, one]);
  });

  it('[ZGO-02] two calls one after the other run lsof twice, so a process that started in between is seen (valid)', async () => {
    const probe = probeOf();
    let current = listing(`11 ${FOLDER_A}`);
    const port = portOf(
      execOf(probe, { lsof: () => good(current), ps: (pid) => good(`node job-${pid}\n`) }),
    );
    expect(valueOf(await run(port.processesIn(FOLDER_A)))).toStrictEqual([
      { pid: 11, command: 'node job-11' },
    ]);
    current = listing(`11 ${FOLDER_A}`, `13 ${FOLDER_A}`);
    expect(valueOf(await run(port.processesIn(FOLDER_A)))).toStrictEqual([
      { pid: 11, command: 'node job-11' },
      { pid: 13, command: 'node job-13' },
    ]);
    expect(probe.lsof).toHaveLength(2);
  });

  it('[ZGO-03] the ps calls of one folder run side by side and the answer keeps the order of the listing (valid)', async () => {
    const probe = probeOf();
    const pids = ['41', '42', '43', '44'];
    const port = portOf(
      execOf(probe, {
        lsof: () => good(listing(...pids.map((pid) => `${pid} ${FOLDER_A}`))),
        ps: (pid) => good(`cmd ${pid}\n`),
      }),
    );
    const found = valueOf(await run(port.processesIn(FOLDER_A)));
    expect(found).toStrictEqual(pids.map((pid) => ({ pid: Number(pid), command: `cmd ${pid}` })));
    expect(probe.ps).toHaveLength(4);
    expect(probe.flight.peak).toBeGreaterThan(1);
  });

  it('[ZGO-04] an lsof that exits 2 fails the call, and the next call after it works (invalid)', async () => {
    const probe = probeOf();
    let broken = true;
    const port = portOf(
      execOf(probe, {
        lsof: () => (broken ? { code: 2, stdout: '', stderr: 'lsof: unsupported' } : good('')),
      }),
    );
    expect(valueOf(await run(port.processesIn(FOLDER_A)))).toBe('git -d cwd: lsof: unsupported');
    broken = false;
    expect(valueOf(await run(port.processesIn(FOLDER_A)))).toStrictEqual([]);
  });

  it('[ZGO-05] a process that ps no longer knows is dropped and one whose command line ps cannot read is kept with the program name of lsof (exceptional)', async () => {
    const probe = probeOf();
    const port = portOf(
      execOf(probe, {
        lsof: () => good(listing(`51 ${FOLDER_A}`, `52 ${FOLDER_A}`, `53 ${FOLDER_A}`)),
        ps: psOf,
      }),
    );
    expect(valueOf(await run(port.processesIn(FOLDER_A)))).toStrictEqual([
      { pid: 51, command: 'node alive' },
      { pid: 53, command: 'node' },
    ]);
  });

  it('[ZGO-06] a folder that no process holds gives an empty list and starts no ps (valid)', async () => {
    const probe = probeOf();
    const port = portOf(execOf(probe, { lsof: () => good(SNAPSHOT) }));
    expect(valueOf(await run(port.processesIn('/work/none')))).toStrictEqual([]);
    expect(probe.ps).toHaveLength(0);
  });

  it('[ZGO-07] an exec that throws inside the shared listing ends the caller as a panic and leaves no stuck flight (exceptional)', async () => {
    const probe = probeOf();
    let first = true;
    const exec: Exec = (input) => {
      if (!first) return execOf(probe, { lsof: () => good('') })(input);
      first = false;
      return op<{ errors: ExecError }>('boom')(async (ctx) => {
        await ctx.sleep(5);
        return panic(new Error('boom'));
      });
    };
    const port = portOf(exec);
    const broken = await run(port.processesIn(FOLDER_A));
    expect(['ok', 'failure']).not.toContain(broken.kind);
    expect(valueOf(await run(port.processesIn(FOLDER_A)))).toStrictEqual([]);
  });

  it('[ZGO-08] the listing is read with the same program and arguments as before, in the main clone (valid)', async () => {
    const probe = probeOf();
    const port = portOf(execOf(probe, { lsof: () => good('') }));
    await run(port.processesIn(FOLDER_A));
    expect(probe.lsof.map((call) => [call.command, ...call.args, call.cwd])).toStrictEqual([
      ['lsof', '-d', 'cwd', ROOT],
    ]);
  });

  it('[ZGO-09] one listing answers for each folder whether a process works in it, with no ps (valid)', async () => {
    const probe = probeOf();
    const port = portOf(execOf(probe, { lsof: () => good(SNAPSHOT) }));
    const scan = await run(port.workedFolders());
    const answers = [FOLDER_A, FOLDER_B, '/work/wt', '/work/none'].map((folder) =>
      scan.kind === 'ok' ? scan.value(folder) : undefined,
    );
    expect(answers).toStrictEqual([true, true, false, false]);
    expect(probe.lsof).toHaveLength(1);
    expect(probe.ps).toStrictEqual([]);
  });

  it('[ZGO-10] a listing that fails gives no answer for any folder (exceptional)', async () => {
    const broken = { code: 2, stdout: '', stderr: 'lsof: unsupported' };
    const port = portOf(execOf(probeOf(), { lsof: () => broken }));
    expect(valueOf(await run(port.workedFolders()))).toBe('git -d cwd: lsof: unsupported');
  });
});
