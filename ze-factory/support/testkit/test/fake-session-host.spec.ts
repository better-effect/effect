import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { CoreError } from '@better-effect/zf-model';
import { CORE_CODES, TrackerError } from '@better-effect/zf-model';
import { fakeSessionHost } from '@better-effect/zf-testkit';

async function go<A, E>(operation: Op<A, E>): Promise<Result<A, E>> {
  return operation({});
}

async function value<A, E>(operation: Op<A, E>): Promise<A> {
  const result = await go(operation);
  return result.kind === 'ok' ? result.value : panic(result);
}

function codeOf(error: TrackerError | CoreError): string {
  return error instanceof TrackerError ? error.class : error.code;
}

async function failure<A>(operation: Op<A, TrackerError | CoreError>): Promise<string> {
  const result = await go(operation);
  return result.kind === 'failure' ? codeOf(result.error) : result.kind;
}

describe('fake session host: unit tests generated from this BDD description: Given the fake session host, When it is used as the port of herdr-core, Then a terminal holds a shell, a typed harness line starts an agent, the clear command and the exit keys act, a failNext code is returned, a foreign terminal takes no write and no placement, a placement is kept apart from the labels, and failAll breaks every call', () => {
  it('[ADFK-01] an opened terminal holds a shell, and the harness line that is typed into it starts an idle agent', async () => {
    const core = fakeSessionHost();
    const place = await value(core.open({ name: 'slot', cwd: '/clone', shell: 'zsh', where: 'w' }));
    expect(place).toStrictEqual({ name: 'slot', address: 't1' });
    expect(await value(core.agent('slot'))).toBeUndefined();
    expect(await value(core.foreground('slot'))).toStrictEqual(['zsh']);
    await value(core.send('slot', "'claude' '--model' 'm'"));
    const agent = await value(core.agent('slot'));
    expect(agent).toStrictEqual({
      name: 'slot',
      address: 't1',
      kind: 'claude',
      status: 'idle',
      turn: 0,
    });
    expect(await value(core.read('slot'))).toContain('claude model m');
    expect(core.labelsOf('slot')).toStrictEqual({
      ad: 'agent-director',
      'ad-slot': 'slot',
      'ad-summary': 'free',
      where: 'w',
    });
  });

  it('[ADFK-02] a text turns the agent to working, a set status reads back and the env line leaves its mark on the screen', async () => {
    const core = fakeSessionHost();
    await value(core.open({ name: 'a', cwd: '/clone', shell: 'zsh', where: 'w' }));
    await value(core.send('a', "export A='1' && printf 'ad-env-%s-%s\\n' ok n1"));
    expect(await value(core.read('a'))).toContain('ad-env-ok-n1');
    await value(core.send('a', "'codex'"));
    await value(core.send('a', 'do the work'));
    expect((await value(core.agent('a')))?.status).toBe('working');
    expect((await value(core.agent('a')))?.turn).toBe(1);
    core.setStatus('a', 'done');
    expect((await value(core.agent('a')))?.status).toBe('done');
    expect(core.calls.map((call) => call.method)).toContain('send');
  });

  it('[ADFK-03] the clear command keeps the agent idle, bumps the turn and clears the screen', async () => {
    const core = fakeSessionHost();
    await value(core.open({ name: 'a', cwd: '/clone', shell: 'zsh', where: 'w' }));
    await value(core.send('a', "'claude'"));
    core.setScreen('a', 'Work order r1');
    await value(core.send('a', '/clear'));
    const cleared = await value(core.agent('a'));
    expect(cleared?.status).toBe('idle');
    expect(cleared?.turn).toBe(1);
    expect(await value(core.read('a'))).not.toContain('Work order');
  });

  it('[ADFK-15] two exit keys remove the agent, a failNext code is returned, a taken name fails and a foreign terminal takes no write', async () => {
    const core = fakeSessionHost({ coreId: 'server-9' });
    await value(core.open({ name: 'a', cwd: '/c', shell: 'zsh', where: 'l' }));
    await value(core.send('a', "'grok'"));
    await value(core.keys('a', ['ctrl+c']));
    expect(await value(core.agent('a'))).toBeDefined();
    await value(core.keys('a', ['ctrl+c', 'ctrl+c']));
    expect(await value(core.agent('a'))).toBeUndefined();
    expect(await value(core.foreground('a'))).toStrictEqual(['zsh']);
    expect(await value(core.instanceID())).toBe('server-9');
    core.failNext('send', CORE_CODES.notReady);
    expect(await failure(core.send('a', 'x'))).toBe(CORE_CODES.notReady);
    expect(await failure(core.send('b', 'x'))).toBe(CORE_CODES.notFound);
    expect(await failure(core.open({ name: 'a', cwd: '/c', shell: 'zsh', where: 'l' }))).toBe(
      CORE_CODES.nameTaken,
    );
    core.addForeign('t9', 'x9');
    expect(await failure(core.send('t9', 'x'))).toBe(CORE_CODES.notOurs);
    expect(await failure(core.keys('t9', ['esc']))).toBe(CORE_CODES.notOurs);
    expect(await failure(core.label('t9', { a: 'b' }))).toBe(CORE_CODES.notOurs);
    const rows = await value(core.terminals());
    expect(rows.map((row) => [row.name, row.address, row.ours])).toStrictEqual([
      ['a', 't1', true],
      ['t9', 'x9', false],
    ]);
  });

  it('[ADFK-16] a placement is given at open and set later, a foreign terminal takes no placement, and the name, the rules and the gaps come from the seed (valid, invalid)', async () => {
    const core = fakeSessionHost({
      name: 'host-x',
      workerRules: ['rule one'],
      gaps: [{ summary: 'missing a', lines: ['missing a'] }],
    });
    expect(core.name).toBe('host-x');
    expect(core.workerRules).toStrictEqual(['rule one']);
    expect(await value(core.gaps())).toStrictEqual([
      { summary: 'missing a', lines: ['missing a'] },
    ]);
    await value(core.open({ name: 'a', cwd: '/c', shell: 'zsh', where: 'l', placement: 'p1' }));
    expect(await value(core.placementOf('a'))).toBe('p1');
    await value(core.place('a', 'p2'));
    expect(await value(core.placementOf('a'))).toBe('p2');
    expect((await value(core.terminals()))[0]?.placement).toBe('p2');
    expect(core.labelsOf('a')).not.toHaveProperty('placement');
    core.addForeign('f');
    expect(await failure(core.place('f', 'p3'))).toBe(CORE_CODES.notOurs);
    expect(await failure(core.place('nope', 'p3'))).toBe(CORE_CODES.notFound);
    expect(await value(core.placementOf('f'))).toBeUndefined();
    expect(core.snapshotOf('missing')).toBeUndefined();
    expect(core.snapshotOf('f')).toContain('"name":"f"');
  });

  it('[ADFK-17] failAll makes every call fail with its code until it is cleared (exceptional)', async () => {
    const core = fakeSessionHost();
    core.failAll(CORE_CODES.noAnswer);
    expect(await failure(core.version())).toBe(CORE_CODES.noAnswer);
    expect(await failure(core.terminals())).toBe(CORE_CODES.noAnswer);
    expect(await failure(core.open({ name: 'a', cwd: '/c', shell: 'zsh', where: 'l' }))).toBe(
      CORE_CODES.noAnswer,
    );
    core.failAll(undefined);
    expect(await value(core.version())).toBe('0.0.0-fake');
    expect(core.calls.map((call) => call.method)).toStrictEqual([
      'version',
      'terminals',
      'open',
      'version',
    ]);
  });

  it('[ADFK-18] a launcher line starts the agent of its command and keeps the root as the folder of the process, and a plain line keeps none (valid)', async () => {
    const core = fakeSessionHost();
    await value(core.open({ name: 'slot', cwd: '/clone', shell: 'zsh', where: 'w' }));
    await value(
      core.send(
        'slot',
        `/bin/sh -c 'cd "$1" && shift && exec "$@"' ad-start '/work/room' 'codex' '--model' 'gpt-6'`,
      ),
    );
    expect(await value(core.agent('slot'))).toMatchObject({ kind: 'codex' });
    expect(core.cwdOf('slot')).toBe('/work/room');
    expect(core.cwdOf('missing')).toBeUndefined();
    await value(core.open({ name: 'plain', cwd: '/clone', shell: 'zsh', where: 'w' }));
    await value(core.send('plain', "'claude' '--model' 'x'"));
    expect(core.cwdOf('plain')).toBeUndefined();
  });
});
