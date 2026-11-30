/*
Feature: process-main recipe (airlocks/main.ts), generated for migrated programs that run as a long-lived process
  As a developer whose program was a long-running main
  I want a generated runMain that runs one op, stops it on SIGTERM or SIGINT and sets the exit code
  So that shutdown work is awaited and the process ends with a code that says what happened

  Background:
    Given a project in a temp directory
    And the template for airlocks/main.ts

  Scenario: [DL-55] an import of ./airlocks/main.ts with no file writes it from the template
    Given src/a.ts imports ../airlocks/main.ts and that file does not exist
    When generateModules runs
    Then airlocks/main.ts is written and listed as written
    And an existing airlocks/main.ts is left alone and listed as present

  Scenario: [MG-20] an ok op ends with exit code 0 and onShutdown runs once
    Given runMain over an op that succeeds and an onShutdown hook
    When it settles
    Then it resolves 0, sets process.exitCode to 0 and the hook ran once

  Scenario: [MG-20] a typed failure, a defect and an abort each get their own non-zero default code
    Given three ops: one fails, one throws, one is aborted by a signal
    When each is run with runMain
    Then the codes are 1, 2 and 130

  Scenario: [D-25] an exitCode option maps the result to the code
    Given exitCode returns 64 for a failure result
    When a failing op is run
    Then runMain resolves 64

  Scenario: [DL-55] SIGTERM aborts the op and awaits onShutdown before resolving
    Given a long op that stops on abort and an onShutdown that finishes after a delay
    When SIGTERM is emitted
    Then the op sees the abort, onShutdown completes first, and then runMain resolves
    And the signal listeners are removed afterwards

  Scenario: [DL-55] onShutdown that throws turns the result into a defect
    Given an ok op and an onShutdown that throws
    When it settles
    Then the code is the defect code

  Scenario: [DL-55] the template text names onShutdown and never onExit
    Given the template rendered in each import style
    Then the text contains onShutdown and does not contain onExit

Unit tests are generated from this BDD description.
*/
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import type { Template } from '../src/generate.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const MAIN_ID = 'airlocks/main.ts';
const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const IMPORT = "import { runMain } from '../airlocks/main.ts';\nexport const m = runMain;\n";

function mainTemplate(): Template {
  const found = (Object.entries(TEMPLATES) as ReadonlyArray<readonly [string, Template]>).find(
    ([id]) => id === MAIN_ID,
  );
  if (found === undefined) throw new Error('no template for airlocks/main.ts');
  return found[1];
}

const PROBE = String.raw`
import { op } from '@better-effect/core';
import { runMain } from './airlocks/main.ts';

declare const process: {
  exitCode?: number | string | undefined;
  emit(signal: string): boolean;
  listenerCount(signal: string): number;
  stdout: { write(text: string): void };
  exit(code: number): never;
};
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const okOp = op('okOp')(async () => 1);
const failOp = op<{ errors: string }>('failOp')(async ({ fail }) => fail('boom'));
const defectOp = op('defectOp')(async (): Promise<number> => { throw new Error('kaput'); });

let hookRuns = 0;
const okCode = await runMain(okOp, {}, { onShutdown: () => { hookRuns += 1; } });
const okExitCode = process.exitCode;
const failCode = await runMain(failOp, {}, { onShutdown: () => {} });
const defectCode = await runMain(defectOp, {}, { onShutdown: () => {} });
const mapped = await runMain(failOp, {}, { onShutdown: () => {}, exitCode: (r) => (r.kind === 'failure' ? 64 : 0) });

const order: string[] = [];
const longOp = op('longOp')(async ({ signal }) => {
  await new Promise<void>((resolve) => { signal?.addEventListener('abort', () => { order.push('aborted'); resolve(); }); });
  signal?.throwIfAborted();
  return 0;
});
const pending = runMain(longOp, {}, {
  onShutdown: async () => { await sleep(30); order.push('shutdown'); },
});
await sleep(20);
const listenersWhileRunning = process.listenerCount('SIGTERM');
process.emit('SIGTERM');
const signalCode = await pending;
order.push('resolved');
const listenersAfter = process.listenerCount('SIGTERM');

const throwingCode = await runMain(okOp, {}, { onShutdown: () => { throw new Error('cleanup failed'); } });


process.stdout.write(JSON.stringify({
  okCode, okExitCode, hookRuns, failCode, defectCode, mapped, signalCode, order,
  listenersWhileRunning, listenersAfter, throwingCode,
}));
process.exit(0);
`;

interface Probe {
  readonly okCode: number;
  readonly okExitCode: number;
  readonly hookRuns: number;
  readonly failCode: number;
  readonly defectCode: number;
  readonly mapped: number;
  readonly signalCode: number;
  readonly order: readonly string[];
  readonly listenersWhileRunning: number;
  readonly listenersAfter: number;
  readonly throwingCode: number;
}

interface Fixture {
  readonly tsc: { readonly code: number; readonly output: string };
  readonly probe: Probe;
}

let fixturePromise: Promise<Fixture> | undefined;

function fixture(): Promise<Fixture> {
  fixturePromise ??= (async (): Promise<Fixture> => {
    const dir = await makeProject({
      'probe.ts': PROBE,
      'package.json': '{"type":"module"}',
      [MAIN_ID]: mainTemplate().text(PACKAGES_STYLE),
    });
    await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
    const checked = await realPorts.exec.run(
      process.execPath,
      [tscPath, '--noEmit', '-p', 'tsconfig.json'],
      dir,
    );
    const ran = await realPorts.exec.run(
      process.execPath,
      ['--conditions=@better-effect/source', 'probe.ts'],
      dir,
    );
    if (ran.code !== 0) throw new Error(`probe failed (${String(ran.code)}): ${ran.stderr}`);
    return {
      tsc: { code: checked.code, output: checked.stdout + checked.stderr },
      probe: JSON.parse(ran.stdout) as Probe,
    };
  })();
  return fixturePromise;
}

afterAll(cleanupProjects);

describe('templates-main', () => {
  it('[DL-55] an import of airlocks/main.ts with no file writes it; an existing file is left alone', async () => {
    const dir = await makeProject({ 'src/a.ts': IMPORT });
    const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
    expect(result).toEqual([{ module: MAIN_ID, path: MAIN_ID, status: 'written' }]);
    expect(await readFileText(dir, MAIN_ID)).toBe(mainTemplate().text(PACKAGES_STYLE));
    const mine = await makeProject({ 'src/a.ts': IMPORT, [MAIN_ID]: '// mine\n' });
    const again = await generateModules(await projectInfo(mine), ['src/a.ts'], realPorts);
    expect(again).toEqual([{ module: MAIN_ID, path: MAIN_ID, status: 'present' }]);
    expect(await readFileText(mine, MAIN_ID)).toBe('// mine\n');
  });

  it('[MG-20] the template type-checks under strict', async () => {
    const { tsc } = await fixture();
    expect(tsc.output).toBe('');
    expect(tsc.code).toBe(0);
  }, 60_000);

  it('[MG-20] an ok op ends with 0, sets process.exitCode and runs onShutdown once', async () => {
    const { probe } = await fixture();
    expect(probe.okCode).toBe(0);
    expect(probe.okExitCode).toBe(0);
    expect(probe.hookRuns).toBe(1);
  }, 60_000);

  it('[MG-20] failure, defect and abort get the codes 1, 2 and 130', async () => {
    const { probe } = await fixture();
    expect(probe.failCode).toBe(1);
    expect(probe.defectCode).toBe(2);
    expect(probe.signalCode).toBe(130);
  }, 60_000);

  it('[D-25] an exitCode option maps the result to the code', async () => {
    expect((await fixture()).probe.mapped).toBe(64);
  }, 60_000);

  it('[DL-55] SIGTERM aborts the op, awaits onShutdown, then resolves; listeners are removed', async () => {
    const { probe } = await fixture();
    expect(probe.order).toEqual(['aborted', 'shutdown', 'resolved']);
    expect(probe.listenersWhileRunning).toBeGreaterThan(0);
    expect(probe.listenersAfter).toBe(0);
  }, 60_000);

  it('[DL-55] an onShutdown that throws gives the defect code', async () => {
    expect((await fixture()).probe.throwingCode).toBe(2);
  }, 60_000);

  it('[DL-55] the template names onShutdown and never onExit', () => {
    for (const importStyle of ['packages', 'kit'] as const) {
      const text = mainTemplate().text({ importStyle, extension: '.ts' });
      expect(text).toContain('onShutdown');
      expect(text).not.toContain('onExit');
    }
  });
});
