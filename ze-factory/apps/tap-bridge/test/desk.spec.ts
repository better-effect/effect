import { describe, expect, it } from '@rstest/core';
import { op } from '@better-effect/kernel';
import { TERMINAL_NAME } from '../src/config.ts';
import { deskTerminalPort } from '../src/desk.ts';
import type { DeskInput } from '../src/desk.ts';
import { done, failed } from '../src/model/types.ts';
import type { Outcome, TerminalPort } from '../src/model/types.ts';

const CHECK_MS = 60_000;

interface World {
  readonly port: TerminalPort;
  readonly sent: string[];
  readonly calls: { lists: number; revivals: number };
  readonly clock: { now: number };
  readonly desk: {
    terminal: boolean;
    ended: string | undefined;
    programs: (string | undefined)[];
    revive: Outcome<void>;
  };
}

function world(checkMs = CHECK_MS): World {
  const sent: string[] = [];
  const calls = { lists: 0, revivals: 0 };
  const clock = { now: 1000 };
  const desk: World['desk'] = {
    terminal: true,
    ended: undefined,
    programs: ['claude'],
    revive: done(undefined),
  };
  const host: DeskInput['host'] = {
    terminals: () =>
      op('fake-terminals')(async () => {
        calls.lists += 1;
        const row = {
          name: TERMINAL_NAME,
          address: 't1',
          ours: true,
          slot: undefined,
          placement: undefined,
          agent: undefined,
          ...(desk.ended === undefined ? {} : { ended: desk.ended }),
        };
        return Promise.resolve(desk.terminal ? [row] : []);
      }),
    foreground: () =>
      op('fake-foreground')(async () => {
        const program = desk.programs.length > 1 ? desk.programs.shift() : desk.programs[0];
        return Promise.resolve(program === undefined ? undefined : [program]);
      }),
    send: (_name, text) =>
      op('fake-send')(async () => {
        sent.push(text);
        return Promise.resolve();
      }),
  };
  const port = deskTerminalPort({
    host,
    checkMs,
    now: () => clock.now,
    wait: async () => Promise.resolve(),
    revive: async () => {
      calls.revivals += 1;
      return Promise.resolve(desk.revive);
    },
    log: () => undefined,
  });
  return { port, sent, calls, clock, desk };
}

describe('desk terminal: unit tests generated from this BDD description: Given the terminal of the desk session, When a message of the owner goes to it or its check is due, Then a live session gets the text, a terminal that is gone or that shows a shell starts again before the text is sent, a shell never gets a text of the chat, and a check with no time is off', () => {
  it('[DT-01] a live session gets the text with no new start, also when the host names no program (valid)', async () => {
    const run = world();
    expect((await run.port.send('A')).kind).toBe('ok');
    run.desk.programs = [undefined];
    expect((await run.port.send('B')).kind).toBe('ok');
    expect(run.sent).toEqual(['A', 'B']);
    expect(run.calls.revivals).toBe(0);
  });

  it('[DT-02] a terminal that is gone, ended or back in its shell starts again and then gets the text (exceptional)', async () => {
    const run = world();
    run.desk.terminal = false;
    await run.port.send('A');
    run.desk.terminal = true;
    run.desk.ended = 'killed';
    await run.port.send('B');
    run.desk.ended = undefined;
    run.desk.programs = ['zsh'];
    await run.port.send('C');
    expect(run.calls.revivals).toBe(3);
    expect(run.sent).toEqual(['A', 'B', 'C']);
  });

  it('[DT-03] a shell that shows for one check only is no lost session (invalid)', async () => {
    const run = world();
    run.desk.programs = ['zsh', 'claude'];
    await run.port.send('A');
    expect(run.calls.revivals).toBe(0);
    expect(run.sent).toEqual(['A']);
  });

  it('[DT-04] a session that does not start again is a failure and the text is not sent to the shell (exceptional)', async () => {
    const run = world();
    run.desk.programs = ['zsh'];
    run.desk.revive = failed('no start');
    expect((await run.port.send('rm x')).kind).toBe('failure');
    expect(run.sent).toEqual([]);
  });

  it('[DT-05] the check runs when it is due, again after a failure, and then waits its time (valid, exceptional)', async () => {
    const run = world();
    await run.port.tend?.();
    expect(run.calls.lists).toBe(0);
    run.clock.now += CHECK_MS;
    run.desk.terminal = false;
    run.desk.revive = failed('no start');
    expect((await run.port.tend?.())?.kind).toBe('failure');
    run.desk.revive = done(undefined);
    expect((await run.port.tend?.())?.kind).toBe('ok');
    await run.port.tend?.();
    expect(run.calls.revivals).toBe(2);
  });

  it('[DT-06] a check time of 0 sends with no look at the terminal, as before (valid)', async () => {
    const run = world(0);
    run.desk.terminal = false;
    run.clock.now += CHECK_MS;
    await run.port.tend?.();
    await run.port.send('A');
    expect(run.calls).toEqual({ lists: 0, revivals: 0 });
    expect(run.sent).toEqual(['A']);
  });
});
