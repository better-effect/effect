import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run as runOp } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import { CORE_METHODS } from '../src/core-decode.ts';
import { corePort } from '../src/core.ts';
import { CoreError } from '@better-effect/zf-model';
import type { HerdrPort } from '../src/herdr-port.ts';
import { result, rpcError, scriptedCore, KNOWN_PROGRAMS, valueOf } from '@better-effect/zf-testkit';
import type { Scripted, Sent } from '@better-effect/zf-testkit';

const INSTANCE = 'inst-a';
const OURS = {
  name: 's1',
  address: 't1',
  state: 'live',
  labels: { ad: 'agent-director', 'ad-slot': 's1', 'ad-instance': INSTANCE },
  foreground: { pid: 5, name: 'zsh', argv: ['zsh', '-l'], cwd: '/repo' },
  status: null,
  turn: 0,
};
const CLAUDE = {
  ...OURS,
  foreground: { pid: 6, name: 'claude', argv: ['/x/bin/claude', '--model', 'm'], cwd: '/repo' },
  status: { state: 'idle' },
  turn: 4,
};
const FOREIGN = { ...OURS, name: 'other', address: 't9', labels: {} };

function errorOf<A, E>(settled: Result<A, E>): E {
  return settled.kind === 'failure'
    ? settled.error
    : unreachable(`expected a failure, got ${settled.kind}`);
}

const writes = (sent: readonly Sent[]): readonly string[] =>
  sent.map((line) => line.method).filter((method) => /^terminal\.(send|keys|label)$/u.test(method));

describe('herdr-core adapter: unit tests generated from this BDD description: Given a scripted exec that stands for hc connect, When each port method runs, Then it writes one JSON-RPC line with the method of herdr-core, maps each reply and error, and never writes to a terminal that the director did not open', () => {
  const rigged = (
    script: (sent: Sent) => Scripted,
    options: { readonly command?: readonly string[]; readonly timeout?: number } = {},
  ): { readonly port: HerdrPort; readonly sent: Sent[] } => {
    const scripted = scriptedCore(script);
    const port = corePort({
      command: options.command ?? ['hc'],
      exec: scripted.exec,
      harnessOf: KNOWN_PROGRAMS,
      instance: INSTANCE,
      ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
    });
    return { port, sent: scripted.sent };
  };

  const failureOf = async <A>(source: Op<A, CoreError>): Promise<CoreError> =>
    errorOf(await runOp(source));

  it('[AD-HRC-01] each call runs the command words plus connect and writes one JSON-RPC line with the method and params (valid)', async () => {
    const { port, sent } = rigged(() => result({ core: { id: 'c1', name: 'box' } }));
    expect(valueOf(await runOp(port.instanceID()))).toBe('c1');
    expect(sent).toHaveLength(1);
    expect(sent[0]?.command).toBe('hc');
    expect(sent[0]?.args).toStrictEqual(['connect']);
    expect(sent[0]?.stdin).toBe('{"jsonrpc":"2.0","id":1,"method":"server.status","params":{}}\n');
  });

  it('[AD-HRC-02] a command that already holds connect gets no second connect (valid)', async () => {
    const { port, sent } = rigged(() => result({ version: '0.1.23' }), {
      command: ['hc', 'connect', '--session', 'hdtest'],
    });
    expect(valueOf(await runOp(port.version()))).toBe('0.1.23');
    expect(sent[0]?.args).toStrictEqual(['connect', '--session', 'hdtest']);
    expect(sent[0]?.params).toStrictEqual({ generation: 1 });
  });

  it('[AD-HRC-03] open sends terminal.run with the shell, the name, the folder and the labels, and only those options (valid)', async () => {
    const { port, sent } = rigged(() => result({ name: 's1', address: 't7' }));
    const place = valueOf(
      await runOp(port.open({ name: 's1', cwd: '/repo', shell: '/bin/zsh', where: 's1 model' })),
    );
    expect(place).toStrictEqual({ name: 's1', address: 't7' });
    expect(sent[0]?.method).toBe('terminal.run');
    expect(sent[0]?.params).toStrictEqual({
      argv: ['/bin/zsh', '-l'],
      name: 's1',
      cwd: '/repo',
      labels: {
        ad: 'agent-director',
        'ad-slot': 's1',
        'ad-instance': INSTANCE,
        'ad-summary': 'free',
        where: 's1 model',
      },
      no_parent: true,
      no_notify: true,
    });
  });

  it('[AD-HRC-04] a JSON-RPC error gives a CoreError with the data kind as its code (invalid)', async () => {
    for (const kind of ['not_found', 'blocked', 'name_taken', 'status_mismatch']) {
      const { port } = rigged(() => rpcError(kind, `says ${kind}`));
      const failure = await failureOf(
        port.open({ name: 's1', cwd: '/r', shell: 'sh', where: 'w' }),
      );
      expect(failure).toBeInstanceOf(CoreError);
      expect(failure.code).toBe(kind);
      expect(failure.message).toBe(`says ${kind}`);
    }
  });

  it('[AD-HRC-05] a missing program, no answer in time and a failed exit with an error body on stderr each give their code (exceptional)', async () => {
    const missing = rigged(() => ({ kind: 'exec-error', reason: 'not-installed' }));
    expect((await failureOf(missing.port.version())).code).toBe('not-installed');
    const empty = corePort({
      command: [],
      exec: scriptedCore(() => ({ kind: 'exec-error', reason: 'not-installed' })).exec,
      harnessOf: KNOWN_PROGRAMS,
      instance: 'test-instance',
    });
    expect((await failureOf(empty.version())).code).toBe('not-installed');
    const late = rigged(() => ({ kind: 'exec-error', reason: 'timeout' }));
    expect((await failureOf(late.port.version())).code).toBe('no-answer');
    const broke = rigged(() => ({ kind: 'exec-error', reason: 'failed' }));
    expect((await failureOf(broke.port.version())).code).toBe('failed');
    const refused = rigged(() => ({
      kind: 'raw',
      stdout: '',
      stderr: JSON.stringify({ error: { kind: 'unavailable', message: 'no core', hint: 'x' } }),
      code: 3,
    }));
    const failure = await failureOf(refused.port.version());
    expect(failure.code).toBe('unavailable');
    expect(failure.message).toBe('no core');
    const plain = rigged(() => ({ kind: 'raw', stdout: '', stderr: 'boom', code: 2 }));
    const text = await failureOf(plain.port.version());
    expect(text.code).toBe('failed');
    expect(text.message).toBe('boom');
    const silent = rigged(() => ({ kind: 'raw', stdout: '', code: 2 }));
    expect((await failureOf(silent.port.version())).message).toBe('herdr-core exited with 2');
  });

  it('[AD-HRC-06] empty stdout, text that is not JSON and JSON with neither result nor error give bad-json (exceptional)', async () => {
    for (const stdout of ['', 'not json', '{"jsonrpc":"2.0","id":1}\n', '[1]']) {
      const { port } = rigged(() => ({ kind: 'raw', stdout }));
      const failure = await failureOf(port.version());
      expect(failure.code).toBe('bad-json');
      expect(failure.message).toBe('herdr-core printed no reply to hello');
    }
  });

  it('[AD-HRC-07] send, keys and label to a terminal without the director label fail with not_ours and write nothing (invalid; safety)', async () => {
    const { port, sent } = rigged(() => result(FOREIGN));
    for (const failure of [
      await failureOf(port.send('other', 'hi')),
      await failureOf(port.keys('other', ['esc'])),
      await failureOf(port.label('other', { a: 'b' })),
    ]) {
      expect(failure.code).toBe('not_ours');
      expect(failure.message).toBe('the terminal other is not a terminal of the agent-director');
    }
    expect(writes(sent)).toStrictEqual([]);
    expect(sent.map((line) => line.method)).toStrictEqual([
      'terminal.get',
      'terminal.get',
      'terminal.get',
    ]);
  });

  it('[AD-HRC-08] send, keys and label to an own terminal act on the address from terminal.get, not on the name (valid; safety)', async () => {
    const { port, sent } = rigged((line) =>
      line.method === 'terminal.get' ? result(OURS) : result({ turn: 1 }),
    );
    valueOf(await runOp(port.send('s1', 'hello')));
    valueOf(await runOp(port.keys('s1', ['esc', 'enter'])));
    valueOf(await runOp(port.label('s1', { 'ad-summary': 'busy' })));
    expect(sent.filter((line) => line.method !== 'terminal.get')).toMatchObject([
      { method: 'terminal.send', params: { terminal: 't1', text: 'hello' } },
      { method: 'terminal.keys', params: { terminal: 't1', keys: ['esc', 'enter'] } },
      { method: 'terminal.label', params: { terminal: 't1', labels: { 'ad-summary': 'busy' } } },
    ]);
    expect(
      sent.filter((line) => line.method === 'terminal.get').map((line) => line.params),
    ).toStrictEqual([{ terminal: 's1' }, { terminal: 's1' }, { terminal: 's1' }]);
  });

  it('[AD-HRC-16] send, keys, label and place to a terminal of another runner instance fail with not_ours and write nothing (invalid; safety)', async () => {
    const other = { ...OURS, labels: { ...OURS.labels, 'ad-instance': 'inst-b' } };
    const { port, sent } = rigged(() => result(other));
    for (const failure of [
      await failureOf(port.send('s1', 'hi')),
      await failureOf(port.keys('s1', ['esc'])),
      await failureOf(port.label('s1', { a: 'b' })),
      await failureOf(port.place('s1', 'sp1')),
    ]) {
      expect(failure.code).toBe('not_ours');
      expect(failure.unwritten).toBe(true);
    }
    expect(writes(sent)).toStrictEqual([]);
    expect(sent.map((line) => line.method)).toStrictEqual([
      'terminal.get',
      'terminal.get',
      'terminal.get',
      'terminal.get',
    ]);
  });

  it('[AD-HRC-17] a terminal of the director with no instance label is accepted once and gets the label before the write (exceptional)', async () => {
    const old = { ...OURS, labels: { ad: 'agent-director', 'ad-slot': 's1' } };
    const { port, sent } = rigged((line) =>
      line.method === 'terminal.get' ? result(old) : result({ turn: 1 }),
    );
    valueOf(await runOp(port.send('s1', 'hello')));
    expect(
      sent.map((line) => [line.method, line.params['labels'] ?? line.params['text']]),
    ).toStrictEqual([
      ['terminal.get', undefined],
      ['terminal.label', { 'ad-instance': INSTANCE }],
      ['terminal.send', 'hello'],
    ]);
  });

  it('[AD-HRC-09] send has a 90 000 ms limit, keys and open 30 000, the rest 20 000 or the given limit (valid)', async () => {
    const { port, sent } = rigged((line) => {
      if (line.method === 'terminal.get') return result(OURS);
      if (line.method === 'terminal.run') return result({ name: 's1', address: 't1' });
      if (line.method === 'terminal.read') return result({ text: 'x', complete: true });
      return result({ turn: 0 });
    });
    valueOf(await runOp(port.send('s1', 'a')));
    valueOf(await runOp(port.keys('s1', ['esc'])));
    valueOf(await runOp(port.open({ name: 's1', cwd: '/r', shell: 'sh', where: 'w' })));
    valueOf(await runOp(port.read('s1')));
    const limits = sent.map((line) => [line.method, line.timeout]);
    expect(limits).toStrictEqual([
      ['terminal.get', 20_000],
      ['terminal.send', 90_000],
      ['terminal.get', 20_000],
      ['terminal.keys', 30_000],
      ['terminal.run', 30_000],
      ['terminal.read', 20_000],
    ]);
    const quick = rigged(() => result({ version: 'v' }), { timeout: 100 });
    valueOf(await runOp(quick.port.version()));
    expect(quick.sent[0]?.timeout).toBe(100);
  });

  it('[AD-HRC-10] read(name) asks for lines 0 and gives the text, and a history read that is not complete fails with busy (valid, invalid)', async () => {
    const { port, sent } = rigged((line) =>
      result({ text: 'screen', complete: line.params['lines'] === 0, how: 'screen' }),
    );
    expect(valueOf(await runOp(port.read('s1')))).toBe('screen');
    expect(sent[0]?.params).toStrictEqual({ terminal: 's1', lines: 0 });
    const busy = await failureOf(port.read('s1', 120));
    expect(busy.code).toBe('busy');
    expect(busy.message).toBe('the history of s1 is not complete');
    const whole = rigged(() => result({ text: 'history', complete: true }));
    expect(valueOf(await runOp(whole.port.read('s1', 120)))).toBe('history');
    expect(whole.sent[0]?.params).toStrictEqual({ terminal: 's1', lines: 120 });
    const odd = rigged(() => result({ nothing: true }));
    expect((await failureOf(odd.port.read('s1'))).code).toBe('bad-json');
  });

  it('[AD-HRC-11] agent gives undefined for not_found, finished and a shell, and a decoded agent for claude (valid, invalid)', async () => {
    const missing = rigged(() => rpcError('not_found'));
    expect(valueOf(await runOp(missing.port.agent('s9')))).toBeUndefined();
    const finished = rigged(() => rpcError('finished'));
    expect(valueOf(await runOp(finished.port.agent('s1')))).toBeUndefined();
    const shell = rigged(() => result(OURS));
    expect(valueOf(await runOp(shell.port.agent('s1')))).toBeUndefined();
    const claude = rigged(() => result(CLAUDE));
    expect(valueOf(await runOp(claude.port.agent('s1')))).toStrictEqual({
      name: 's1',
      address: 't1',
      kind: 'claude',
      status: 'idle',
      turn: 4,
    });
    const refused = rigged(() => rpcError('unavailable'));
    expect((await failureOf(refused.port.agent('s1'))).code).toBe('unavailable');
  });

  it('[AD-HRC-12] terminals marks a row with the director label as ours and keeps a same-named row without it as not ours (valid; safety)', async () => {
    const { port, sent } = rigged(() =>
      result({ terminals: [OURS, FOREIGN, CLAUDE, { name: null }, 7] }),
    );
    const rows = valueOf(await runOp(port.terminals()));
    expect(rows.map((row) => [row.name, row.address, row.ours, row.slot])).toStrictEqual([
      ['s1', 't1', true, 's1'],
      ['other', 't9', false, undefined],
      ['s1', 't1', true, 's1'],
    ]);
    expect(rows[2]?.agent?.kind).toBe('claude');
    expect(sent[0]?.params).toStrictEqual({});
  });

  it('[AD-HRC-13] coreID gives core.id, answers is true on a reply and false on unavailable or no-answer, and version comes from hello (valid, exceptional)', async () => {
    const answering = rigged(() => result({ core: { id: 'c1' } }));
    expect(valueOf(await runOp(answering.port.answers()))).toBe(true);
    for (const script of [
      (): Scripted => rpcError('unavailable'),
      (): Scripted => ({ kind: 'exec-error', reason: 'timeout' }),
      (): Scripted => ({ kind: 'raw', stdout: '', stderr: 'down', code: 1 }),
    ]) {
      expect(valueOf(await runOp(rigged(script).port.answers()))).toBe(false);
    }
    const missing = rigged(() => ({ kind: 'exec-error', reason: 'not-installed' }));
    expect((await failureOf(missing.port.answers())).code).toBe('not-installed');
    const none = rigged(() => result({}));
    expect(valueOf(await runOp(none.port.instanceID()))).toBeUndefined();
    const hello = rigged(() => result({ version: '0.1.23' }));
    expect(valueOf(await runOp(hello.port.version()))).toBe('0.1.23');
    const bare = rigged(() => result({}));
    expect(valueOf(await runOp(bare.port.version()))).toBe('');
  });

  it('[AD-HRC-14] foreground names the program in the foreground, and nothing for a finished terminal (valid, exceptional)', async () => {
    const live = rigged(() => result(CLAUDE));
    expect(valueOf(await runOp(live.port.foreground('s1')))).toStrictEqual(['claude']);
    const done = rigged(() => result({ ...OURS, state: 'finished', foreground: null }));
    expect(valueOf(await runOp(done.port.foreground('s1')))).toBeUndefined();
    const gone = rigged(() => rpcError('not_found'));
    expect((await failureOf(gone.port.foreground('s1'))).code).toBe('not_found');
  });

  it('[AD-HRC-15] the port writes only the methods that CORE_METHODS lists and never kills, removes, keeps, stops or restarts (safety)', async () => {
    const { port, sent } = rigged((line) => {
      if (line.method === 'terminal.get') return result(OURS);
      if (line.method === 'terminal.list') return result({ terminals: [] });
      if (line.method === 'terminal.run') return result({ name: 's1', address: 't1' });
      if (line.method === 'terminal.read') return result({ text: '', complete: true });
      if (line.method === 'hello') return result({ methods: [], generation: 1 });
      return result({ turn: 0 });
    });
    valueOf(await runOp(port.version()));
    valueOf(await runOp(port.answers()));
    valueOf(await runOp(port.instanceID()));
    valueOf(await runOp(port.contract()));
    valueOf(await runOp(port.terminals()));
    valueOf(await runOp(port.open({ name: 's1', cwd: '/r', shell: 'sh', where: 'w' })));
    valueOf(await runOp(port.label('s1', {})));
    valueOf(await runOp(port.send('s1', 'x')));
    valueOf(await runOp(port.keys('s1', ['esc'])));
    valueOf(await runOp(port.foreground('s1')));
    valueOf(await runOp(port.agent('s1')));
    valueOf(await runOp(port.read('s1')));
    const used = [...new Set(sent.map((line) => line.method))];
    expect(used.filter((method) => !CORE_METHODS.includes(method))).toStrictEqual([]);
    expect(used).not.toContain('terminal.kill');
    expect(used).not.toContain('terminal.rm');
    expect(used).not.toContain('terminal.keep');
    expect(used).not.toContain('server.stop');
    expect(used).not.toContain('server.restart');
  });
});
