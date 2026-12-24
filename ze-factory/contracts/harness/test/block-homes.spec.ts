import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import {
  rememberBlock,
  removeBlocks,
  savedBlocks,
  sessionRootsOf,
  SetupError,
  wholeTexts,
} from '../src/otel/index.ts';
import type { BlockRemoval, OtelSetup } from '../src/otel/index.ts';
import { memorySetup } from '../src/testkit/index.ts';

const HOME = '/person';
const KIT = { id: 'kit', variable: 'KIT_HOME', folder: '.kit' };
const FILES = ['/a', '/b', '/none', '/a'];
const REMOVAL: Omit<BlockRemoval, 'texts'> = {
  name: 'Kit',
  what: 'removed Kit',
  section: 'kit-block',
  owned: [{ path: ['ours'] }, { path: ['mine'] }],
  hasBlock: (text) => text.includes('ours'),
  without: (text, saved) => `${text.replace('ours = 1\n', '')}${saved}`,
  settled: (text, saved) => text.includes(saved),
};

async function removeAll(setup: OtelSetup): Promise<string> {
  const texts = wholeTexts(setup, 'Kit', FILES);
  return texts === undefined
    ? 'kept'
    : (await run(removeBlocks(setup, { ...REMOVAL, texts }))).kind;
}

const note = (file: string, saved?: string, ours = false) => ({ file, saved, ours });
const DENIED = err(new SetupError({ message: 'denied', code: 1 }));

describe('block homes: unit tests generated from this BDD description: Given telemetry blocks in more than one home of a harness, When they are recorded and removed and the session folders are listed, Then a saved text belongs to its own file and only a text of the person replaces it (BLH-01), the removal goes through each file once and forgets it (BLH-02), a file that cannot be read or written, or that has lost a marker, keeps its text and its record until a retry (BLH-03), and the session folders are the ones of the named home, the standard home and the profile, each once (BLH-04)', () => {
  it('[BLH-01] each file keeps its own saved text until a text of the person comes (valid, exceptional)', async () => {
    const { setup } = memorySetup({});
    for (const each of [note('/a', 'first'), note('/a'), note('/a', '\n'), note('/b')]) {
      await run(rememberBlock(setup, 'kit-block', each));
    }
    await run(rememberBlock(setup, 'kit-block', note('/a', 'of the director', true)));
    const saved = new Map([
      ['/a', 'first'],
      ['/b', undefined],
    ]);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(ok(saved));
    await run(rememberBlock(setup, 'kit-block', note('/a', 'second')));
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(
      ok(new Map([...saved, ['/a', 'second']])),
    );
  });

  it('[BLH-02] the block leaves each file, and the record is empty after that (valid)', async () => {
    const { setup, files, lines } = memorySetup({ '/a': 'ours = 1\na = 1\n', '/b': 'b = 1\n' });
    await run(rememberBlock(setup, 'kit-block', note('/a', '')));
    expect(await removeAll(setup)).toBe('ok');
    expect([files.get('/a'), files.get('/b')]).toStrictEqual(['a = 1\n', 'b = 1\n']);
    expect(lines).toStrictEqual(['changed: removed Kit (/a)']);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(ok(new Map()));
  });

  it('[BLH-03] a damaged file keeps every file and every record, and the retry ends the removal (invalid, exceptional)', async () => {
    const good = 'ours = 1\na = 1\n';
    const start = '# >>> better-effect kit\n';
    const { setup, files, lines } = memorySetup({ '/a': good, '/b': good });
    await run(rememberBlock(setup, 'kit-block', note('/a', 'mine = 1\n')));
    const kept = await run(savedBlocks(setup, 'kit-block'));
    const { readText, writeText } = setup.system;
    const unread = (file: string) => (file === '/b' ? DENIED : readText(file));
    const unwritten = (file: string, text: string) =>
      file === '/a' ? DENIED : writeText(file, text);
    expect(await removeAll({ ...setup, system: { ...setup.system, readText: unread } })).toBe(
      'kept',
    );
    expect(lines.at(-1)).toBe('FAIL Kit (/b is left as it is: it cannot be read)');
    files.set('/b', `${start}${good}`);
    expect(await removeAll(setup)).toBe('kept');
    expect(lines.at(-1)).toContain('has no closing marker');
    files.set('/b', good);
    const system = { ...setup.system, writeText: unwritten };
    expect(await removeAll({ ...setup, system })).toBe('failure');
    expect([files.get('/a'), files.get('/b')]).toStrictEqual([good, good]);
    files.set('/a', 'a = 1\n');
    expect(await removeAll(setup)).toBe('ok');
    expect(lines.join('\n')).toContain('/a lost the markers of the director');
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(kept);
    for (const file of ['/a', '/b']) files.set(file, good);
    expect(await removeAll(setup)).toBe('ok');
    expect([files.get('/a'), files.get('/b')]).toStrictEqual(['a = 1\nmine = 1\n', 'a = 1\n']);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(ok(new Map()));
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
