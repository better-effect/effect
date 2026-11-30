/*
Feature: polish launchers (headless AI harness programs behind the PolishHarness port)
  As a developer who runs the upgrade polish loop
  I want the CLI to start my own AI program headless for one round
  So that I can pick claude-code, codex, cursor or gemini, or let the CLI pick one that is installed

  Background:
    Given a fake process port that records every command, its arguments and its folder
    And a fake file port whose files stand for programs found in the PATH folders
    And no real AI program is ever started and nothing uses the network

  @DL-31
  Scenario: claude-code runs headless with the prompt and may edit files
    Given a launcher for "claude-code"
    When it fixes a batch in the repository folder
    Then exactly one process ran: the program "claude" in the repository folder
    And its arguments hold the headless flag "-p", the permission mode "acceptEdits" and one prompt text

  @DL-31
  Scenario: codex runs its non-interactive command
    Given a launcher for "codex"
    When it fixes a batch in the repository folder
    Then exactly one process ran: the program "codex" in the repository folder
    And its first argument is "exec" and the last argument is the prompt text

  @DL-31
  Scenario: cursor runs the cursor-agent program headless
    Given a launcher for "cursor"
    When it fixes a batch in the repository folder
    Then exactly one process ran: the program "cursor-agent" in the repository folder
    And its arguments hold the headless flag "-p", the flag "--force" and the prompt text

  @DL-31
  Scenario: gemini runs headless with edits approved
    Given a launcher for "gemini"
    When it fixes a batch in the repository folder
    Then exactly one process ran: the program "gemini" in the repository folder
    And its arguments hold the headless flag "-p", "--approval-mode" followed by "auto_edit", and the prompt text

  @DL-31
  Scenario: the prompt carries the batch, the round and the fences
    Given a launcher for any harness
    When it fixes the batch "src/a.ts:1 some finding" in round 3
    Then the prompt text contains the batch text and the round number 3
    And it tells the harness not to weaken, skip or delete tests and not to edit the report folder

  @DL-31
  Scenario: each launcher reports its name and a stable prompt identity
    Given launchers for all four harnesses
    Then each launcher name is its harness name
    And the prompt file is the same text for all of them
    And the prompt hash is 64 hex characters and equal for two launchers of the same harness

  @DL-31
  Scenario: the version is the trimmed output of the version flag
    Given a launcher for "gemini" and a process that answers "0.9.1\n" to "--version"
    When the version is asked
    Then it resolves with "0.9.1"
    And the process ran was the program "gemini" with the single argument "--version"

  @DL-31 @DL-49
  Scenario: a non-zero exit makes the round fail with the error text
    Given a launcher whose process exits with code 2 and the error text "no credit"
    When it fixes a batch
    Then it rejects with an error that holds the program name, the code 2 and "no credit"

  @DL-31
  Scenario: a missing program makes the round fail instead of crashing the loop
    Given a launcher whose process port rejects because the program does not exist
    When it fixes a batch
    Then it rejects with an error

  @DL-31
  Scenario: a failing version command rejects the version
    Given a launcher whose version command exits with code 1
    When the version is asked
    Then it rejects with an error

  @DL-31
  Scenario: auto detection picks the only program that is installed
    Given the PATH has two folders and only the "gemini" program is in the second one
    When detection runs
    Then it answers "gemini"

  @DL-31
  Scenario: auto detection follows a fixed order
    Given all four programs are installed
    Then detection answers "claude-code"
    And when "claude" is missing it answers "codex"
    And when "codex" is also missing it answers "cursor"
    And when "cursor-agent" is also missing it answers "gemini"

  @DL-31
  Scenario: detection finds nothing
    Given no program is in any PATH folder, or the PATH is empty, or the PATH is not set
    When detection runs
    Then it answers nothing

  @DL-31
  Scenario: detection never starts a process
    Given all four programs are installed
    When detection runs
    Then the process port saw no command

  @DL-31
  Scenario: choice "auto" gives the detected launcher
    Given only "codex" is installed
    When the choice "auto" is resolved
    Then the launcher is for "codex" and there is no report line

  @DL-31
  Scenario: choice "auto" with nothing installed falls back to off with a report line
    Given no program is installed
    When the choice "auto" is resolved
    Then there is no launcher
    And the report line says that no AI harness was found and the polish loop is off

  @DL-31
  Scenario: an explicit harness that is installed gives its launcher
    Given "cursor-agent" and "codex" are installed
    When the choice "codex" is resolved
    Then the launcher is for "codex"

  @DL-31
  Scenario: an explicit harness that is not installed falls back to off with a report line
    Given only "claude" is installed
    When the choice "gemini" is resolved
    Then there is no launcher
    And the report line names "gemini" and says the polish loop is off

  @DL-31
  Scenario: choice "off" does nothing
    When the choice "off" is resolved
    Then there is no launcher and no report line
    And no PATH folder was looked at and no process ran

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import {
  HARNESS_ORDER,
  HARNESS_PROGRAM,
  detectHarness,
  launcherFor,
  resolveHarness,
} from '../src/polish/launchers.ts';
import type { HarnessName } from '../src/polish.ts';
import type { ExecCall } from './support/fake-ports.ts';
import { fakeWorld } from './support/fake-ports.ts';

const REPO = '/work/repo';
const NAMES: readonly HarnessName[] = ['claude-code', 'codex', 'cursor', 'gemini'];
const PROGRAM: Readonly<Record<HarnessName, string>> = {
  'claude-code': 'claude',
  codex: 'codex',
  cursor: 'cursor-agent',
  gemini: 'gemini',
};
const BIN_A = '/usr/local/bin';
const BIN_B = '/opt/tools/bin';
const PATH = `${BIN_A}:${BIN_B}`;

function installed(programs: readonly string[], folder: string = BIN_A): Record<string, string> {
  return Object.fromEntries(programs.map((program) => [`${folder}/${program}`, '']));
}

function world(exec?: (call: ExecCall) => { code: number; stdout: string; stderr: string }) {
  return fakeWorld(exec === undefined ? {} : { exec });
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) return error;
  }
  throw new Error('expected a rejection');
}

describe('polish launchers', () => {
  it('[@DL-31] claude-code runs headless with the prompt and may edit files', async () => {
    const w = world();
    await launcherFor('claude-code', w.ports).fix({ batch: 'B', repo: REPO, round: 1 });
    expect(w.execCalls).toHaveLength(1);
    const call = w.execCalls[0];
    expect(call?.command).toBe('claude');
    expect(call?.cwd).toBe(REPO);
    expect(call?.args).toContain('-p');
    const mode = call?.args.indexOf('--permission-mode') ?? -1;
    expect(mode).toBeGreaterThanOrEqual(0);
    expect(call?.args[mode + 1]).toBe('acceptEdits');
    expect(call?.args.filter((arg) => arg.includes('B'))).toHaveLength(1);
  });

  it('[@DL-31] codex runs its non-interactive command', async () => {
    const w = world();
    await launcherFor('codex', w.ports).fix({ batch: 'B', repo: REPO, round: 1 });
    expect(w.execCalls).toHaveLength(1);
    const call = w.execCalls[0];
    expect(call?.command).toBe('codex');
    expect(call?.cwd).toBe(REPO);
    expect(call?.args[0]).toBe('exec');
    expect(call?.args.at(-1)).toContain('B');
  });

  it('[@DL-31] cursor runs the cursor-agent program headless', async () => {
    const w = world();
    await launcherFor('cursor', w.ports).fix({ batch: 'B', repo: REPO, round: 1 });
    expect(w.execCalls).toHaveLength(1);
    const call = w.execCalls[0];
    expect(call?.command).toBe('cursor-agent');
    expect(call?.cwd).toBe(REPO);
    expect(call?.args).toContain('-p');
    expect(call?.args).toContain('--force');
    expect(call?.args.at(-1)).toContain('B');
  });

  it('[@DL-31] gemini runs headless with edits approved', async () => {
    const w = world();
    await launcherFor('gemini', w.ports).fix({ batch: 'B', repo: REPO, round: 1 });
    expect(w.execCalls).toHaveLength(1);
    const call = w.execCalls[0];
    expect(call?.command).toBe('gemini');
    expect(call?.cwd).toBe(REPO);
    expect(call?.args).toContain('-p');
    const mode = call?.args.indexOf('--approval-mode') ?? -1;
    expect(mode).toBeGreaterThanOrEqual(0);
    expect(call?.args[mode + 1]).toBe('auto_edit');
    expect(call?.args.filter((arg) => arg.includes('B'))).toHaveLength(1);
  });

  it('[@DL-31] the prompt carries the batch, the round and the fences', async () => {
    for (const name of NAMES) {
      const w = world();
      await launcherFor(name, w.ports).fix({
        batch: 'src/a.ts:1 some finding',
        repo: REPO,
        round: 3,
      });
      const prompt = (w.execCalls[0]?.args ?? []).join('\n');
      expect(prompt).toContain('src/a.ts:1 some finding');
      expect(prompt).toContain('3');
      expect(prompt).toMatch(/test/i);
      expect(prompt).toMatch(/weaken|skip|delete/i);
      expect(prompt).toContain('be-migration');
    }
  });

  it('[@DL-31] each launcher reports its name and a stable prompt identity', () => {
    const w = world();
    const launchers = NAMES.map((name) => launcherFor(name, w.ports));
    expect(launchers.map((launcher) => launcher.name)).toEqual([...NAMES]);
    expect(new Set(launchers.map((launcher) => launcher.promptFile)).size).toBe(1);
    for (const launcher of launchers) expect(launcher.promptHash).toMatch(/^[0-9a-f]{64}$/);
    expect(launcherFor('codex', w.ports).promptHash).toBe(launcherFor('codex', w.ports).promptHash);
    expect(launchers[0]?.promptFile.length).toBeGreaterThan(0);
  });

  it('[@DL-31] the version is the trimmed output of the version flag', async () => {
    const w = world(() => ({ code: 0, stdout: '0.9.1\n', stderr: '' }));
    await expect(launcherFor('gemini', w.ports).version()).resolves.toBe('0.9.1');
    expect(w.execCalls).toHaveLength(1);
    expect(w.execCalls[0]?.command).toBe('gemini');
    expect(w.execCalls[0]?.args).toEqual(['--version']);
  });

  it('[@DL-31 @DL-49] a non-zero exit makes the round fail with the error text', async () => {
    const w = world(() => ({ code: 2, stdout: '', stderr: 'no credit' }));
    const error = await rejection(
      launcherFor('codex', w.ports).fix({ batch: 'B', repo: REPO, round: 1 }),
    );
    expect(error.message).toContain('codex');
    expect(error.message).toContain('2');
    expect(error.message).toContain('no credit');
  });

  it('[@DL-31] a missing program makes the round fail instead of crashing the loop', async () => {
    const base = world();
    const ports = {
      ...base.ports,
      exec: { run: () => Promise.reject(new Error('spawn claude ENOENT')) },
    };
    const error = await rejection(
      launcherFor('claude-code', ports).fix({ batch: 'B', repo: REPO, round: 1 }),
    );
    expect(error).toBeInstanceOf(Error);
  });

  it('[@DL-31] a failing version command rejects the version', async () => {
    const w = world(() => ({ code: 1, stdout: '', stderr: 'boom' }));
    const error = await rejection(launcherFor('cursor', w.ports).version());
    expect(error).toBeInstanceOf(Error);
  });

  it('[@DL-31] auto detection picks the only program that is installed', async () => {
    const w = fakeWorld({ files: installed(['gemini'], BIN_B) });
    await expect(detectHarness(w.ports, { PATH })).resolves.toBe('gemini');
  });

  it('[@DL-31] auto detection follows a fixed order', async () => {
    expect(HARNESS_ORDER).toEqual([...NAMES]);
    expect(HARNESS_PROGRAM).toEqual(PROGRAM);
    const programs = ['claude', 'codex', 'cursor-agent', 'gemini'];
    for (const [index, expected] of NAMES.entries()) {
      const w = fakeWorld({ files: installed(programs.slice(index)) });
      await expect(detectHarness(w.ports, { PATH })).resolves.toBe(expected);
    }
  });

  it('[@DL-31] detection finds nothing', async () => {
    const empty = fakeWorld({ files: installed(['unrelated']) });
    await expect(detectHarness(empty.ports, { PATH })).resolves.toBeUndefined();
    await expect(detectHarness(empty.ports, { PATH: '' })).resolves.toBeUndefined();
    await expect(detectHarness(empty.ports, {})).resolves.toBeUndefined();
  });

  it('[@DL-31] detection never starts a process', async () => {
    const w = fakeWorld({ files: installed(['claude', 'codex', 'cursor-agent', 'gemini']) });
    await detectHarness(w.ports, { PATH });
    expect(w.execCalls).toHaveLength(0);
  });

  it('[@DL-31] choice "auto" gives the detected launcher', async () => {
    const w = fakeWorld({ files: installed(['codex']) });
    const choice = await resolveHarness('auto', w.ports, { PATH });
    expect(choice.harness?.name).toBe('codex');
    expect(choice.report).toBeUndefined();
  });

  it('[@DL-31] choice "auto" with nothing installed falls back to off with a report line', async () => {
    const w = fakeWorld();
    const choice = await resolveHarness('auto', w.ports, { PATH });
    expect(choice.harness).toBeUndefined();
    expect(choice.report).toMatch(/no AI harness/i);
    expect(choice.report).toMatch(/off/);
  });

  it('[@DL-31] an explicit harness that is installed gives its launcher', async () => {
    const w = fakeWorld({ files: installed(['cursor-agent', 'codex']) });
    const choice = await resolveHarness('codex', w.ports, { PATH });
    expect(choice.harness?.name).toBe('codex');
  });

  it('[@DL-31] an explicit harness that is not installed falls back to off with a report line', async () => {
    const w = fakeWorld({ files: installed(['claude']) });
    const choice = await resolveHarness('gemini', w.ports, { PATH });
    expect(choice.harness).toBeUndefined();
    expect(choice.report).toContain('gemini');
    expect(choice.report).toMatch(/off/);
  });

  it('[@DL-31] choice "off" does nothing', async () => {
    let looked = 0;
    const base = fakeWorld({ files: installed(['claude']) });
    const ports = {
      ...base.ports,
      fs: {
        ...base.ports.fs,
        exists: (path: string) => {
          looked += 1;
          return base.ports.fs.exists(path);
        },
      },
    };
    const choice = await resolveHarness('off', ports, { PATH });
    expect(choice.harness).toBeUndefined();
    expect(choice.report).toBeUndefined();
    expect(looked).toBe(0);
    expect(base.execCalls).toHaveLength(0);
  });
});
