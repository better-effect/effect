import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import {
  readIfThere,
  rememberBlock,
  removeBlocks,
  savedBlocks,
  sessionRootsOf,
  SetupError,
} from '../src/otel/index.ts';
import type { BlockRemoval } from '../src/otel/index.ts';
import { memorySetup } from '../src/testkit/index.ts';

const HOME = '/person';
const KIT = { id: 'kit', variable: 'KIT_HOME', folder: '.kit' };
const REMOVAL: BlockRemoval = {
  name: 'Kit',
  what: 'removed Kit',
  section: 'kit-block',
  owned: [{ path: ['ours'] }],
  files: ['/a', '/b', '/none', '/a'],
  hasBlock: (text) => text.includes('ours'),
  without: (text) => text.replace('ours = 1\n', ''),
};
const DENIED = err(new SetupError({ message: 'denied', code: 1 }));

describe('block homes: unit tests generated from this BDD description: Given telemetry blocks in more than one home of a harness, When they are recorded and removed and the session folders are listed, Then a saved text belongs to its own file and a later unknown text does not replace it (BLH-01), the removal goes through each file once and forgets it (BLH-02), a file that cannot be read or rewritten makes the removal incomplete and stays recorded (BLH-03), and the session folders are the ones of the named home, the standard home and the profile, each once (BLH-04)', () => {
  it('[BLH-01] each file keeps its own saved text (valid, exceptional)', async () => {
    const { setup } = memorySetup({});
    await run(rememberBlock(setup, 'kit-block', '/a', 'first'));
    await run(rememberBlock(setup, 'kit-block', '/a', undefined));
    await run(rememberBlock(setup, 'kit-block', '/b', undefined));
    const saved = await run(savedBlocks(setup, 'kit-block'));
    expect(saved).toStrictEqual(
      ok(
        new Map([
          ['/a', 'first'],
          ['/b', undefined],
        ]),
      ),
    );
    await run(rememberBlock(setup, 'kit-block', '/a', 'second'));
    const again = await run(savedBlocks(setup, 'kit-block'));
    expect(again.kind === 'ok' ? again.value.get('/a') : again.kind).toBe('second');
  });

  it('[BLH-02] the block leaves each file, and the record is empty after that (valid)', async () => {
    const { setup, files, lines } = memorySetup({ '/a': 'ours = 1\na = 1\n', '/b': 'b = 1\n' });
    await run(rememberBlock(setup, 'kit-block', '/a', ''));
    expect(await run(removeBlocks(setup, REMOVAL))).toStrictEqual(ok(true));
    expect([files.get('/a'), files.get('/b')]).toStrictEqual(['a = 1\n', 'b = 1\n']);
    expect(lines).toStrictEqual(['changed: removed Kit (/a)']);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(ok(new Map()));
  });

  it('[BLH-03] a file that cannot be read or rewritten stays and stays recorded (invalid, exceptional)', async () => {
    const seed = { '/a': 'ours = 1\na = "x\n', '/b': 'ours = 1\n' };
    const { setup, files, lines } = memorySetup(seed);
    const { readText } = setup.system;
    const system = {
      ...setup.system,
      readText: (file: string) => (file === '/b' ? DENIED : readText(file)),
    };
    await run(rememberBlock(setup, 'kit-block', '/a', ''));
    expect(await run(removeBlocks({ ...setup, system }, REMOVAL))).toStrictEqual(ok(false));
    expect([files.get('/a'), files.get('/b')]).toStrictEqual([seed['/a'], seed['/b']]);
    expect(lines).toHaveLength(2);
    expect(lines.join('\n')).toContain('FAIL Kit (/b cannot be read)');
    const saved = await run(savedBlocks(setup, 'kit-block'));
    expect(saved.kind === 'ok' ? [...saved.value.keys()] : saved.kind).toStrictEqual(['/a']);
    expect(readIfThere(system, '/none')).toStrictEqual(ok(undefined));
    expect(readIfThere(system, '/b')).toStrictEqual(DENIED);
  });

  it('[BLH-04] the session folders are listed once each, with normalized paths (valid, exceptional)', () => {
    const standard = '/person/.kit/sessions';
    const env = { AGENT_DIRECTOR_HOME: '/director' };
    const profile = '/director/profiles/kit/sessions';
    expect(sessionRootsOf(KIT, env, HOME)).toStrictEqual([standard, profile]);
    expect(sessionRootsOf(KIT, { ...env, KIT_HOME: '/own/' }, HOME)).toStrictEqual([
      '/own/sessions',
      standard,
      profile,
    ]);
    for (const same of [' ', '/person/x/../.kit/']) {
      expect(sessionRootsOf(KIT, { ...env, KIT_HOME: same }, HOME)).toStrictEqual([
        standard,
        profile,
      ]);
    }
  });
});
