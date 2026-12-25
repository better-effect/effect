import { describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import {
  mergeFile,
  rememberAbsent,
  rememberBlock,
  removeBlocks,
  savedBlocks,
  sessionRootsOf,
  SetupError,
  uniqueByRealPath,
  wholeTexts,
} from '../src/otel/index.ts';
import type { BlockRemoval, OtelSetup } from '../src/otel/index.ts';
import { memorySetup } from '../src/testkit/index.ts';

const HOME = '/person';
const KIT = { id: 'kit', variable: 'KIT_HOME', folder: '.kit' };
const FILES = ['/a', '/b', '/none', '/a'];
const BLOCK = '# >>> better-effect kit\nours = 1\n# <<< better-effect kit\n';
const REMOVAL: Omit<BlockRemoval, 'texts'> = {
  name: 'Kit',
  what: 'removed Kit',
  section: 'kit-block',
  owned: [{ path: ['ours'] }, { path: ['mine'] }],
  marker: 'better-effect kit',
  files: ['/a', '/b'],
  hasBlock: (text) => text.includes('# >>> better-effect kit'),
  without: (text, saved) => `${text.replace(BLOCK, '')}${saved}`,
};

async function removeAll(setup: OtelSetup): Promise<string> {
  const texts = wholeTexts(setup, 'Kit', FILES);
  return texts === undefined
    ? 'kept'
    : (await run(removeBlocks(setup, { ...REMOVAL, texts }))).kind;
}

const DENIED = err(new SetupError({ message: 'denied', code: 1 }));

describe('block homes: unit tests generated from this BDD description: Given telemetry blocks in more than one home of a harness, When they are recorded and removed and the session folders are listed, Then a saved text belongs to its own file and no later text replaces it (BLH-01), the removal goes through each file once and forgets it (BLH-02), a file that cannot be read or written, or that has lost a marker, keeps its text and its record until a retry (BLH-03), and the session folders are the ones of the named home, the standard home and the profile, each once (BLH-04), and a record that is there but cannot be read, is empty or does not parse stops each change (BLH-05), and keys that were moved outside the markers keep the file and the record with a failure line until they are gone (BLH-06), and two names of one real file are removed once and both records go, while a name that cannot be resolved counts as itself (BLH-07), and a list of paths keeps the first name of each real path (BLH-08), and two names of one file with different saved texts keep the file and both records (BLH-09)', () => {
  it('[BLH-01] each file keeps the first text that was saved for it (valid, exceptional)', async () => {
    const { setup } = memorySetup({});
    for (const [file, saved] of [
      ['/a', undefined],
      ['/a', 'first'],
      ['/a', undefined],
      ['/a', 'second'],
      ['/b', undefined],
    ] as const) {
      await run(rememberBlock(setup, 'kit-block', file, saved));
    }
    const saved = new Map([
      ['/a', 'first'],
      ['/b', undefined],
    ]);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(ok(saved));
  });

  it('[BLH-02] the block leaves each file, and the record is empty after that (valid)', async () => {
    const { setup, files, lines } = memorySetup({ '/a': `${BLOCK}a = 1\n`, '/b': 'b = 1\n' });
    await run(rememberBlock(setup, 'kit-block', '/a', ''));
    expect(await removeAll(setup)).toBe('ok');
    expect([files.get('/a'), files.get('/b')]).toStrictEqual(['a = 1\n', 'b = 1\n']);
    expect(lines).toStrictEqual(['changed: removed Kit (/a)']);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(ok(new Map()));
  });

  it('[BLH-03] a damaged file keeps every file and every record, and the retry ends the removal (invalid, exceptional)', async () => {
    const good = `${BLOCK}a = 1\n`;
    const start = '# >>> better-effect kit\n';
    const { setup, files, lines } = memorySetup({ '/a': good, '/b': good });
    await run(rememberBlock(setup, 'kit-block', '/a', 'mine = 1\n'));
    const kept = await run(savedBlocks(setup, 'kit-block'));
    const { readText, writeText } = setup.system;
    const unread = (file: string) => (file === '/b' ? DENIED : readText(file));
    const unwritten = (file: string, text: string) =>
      file === '/a' ? DENIED : writeText(file, text);
    expect(await removeAll({ ...setup, system: { ...setup.system, readText: unread } })).toBe(
      'kept',
    );
    expect(lines.at(-1)).toBe('FAIL Kit (/b is left as it is: it cannot be read)');
    files.set('/b', `${start}a = 1\n`);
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

  it('[BLH-05] a record that cannot be read, is empty or does not parse is never written again (invalid, exceptional)', async () => {
    const { setup, files } = memorySetup({ '/a': BLOCK, '/c.json': '{}' });
    const { prior } = setup.paths;
    await run(rememberBlock(setup, 'kit-block', '/a', 'mine = 1\n'));
    const good = files.get(prior) ?? '';
    const { readText } = setup.system;
    const unread = (file: string) => (file === prior ? DENIED : readText(file));
    for (const [text, system] of [
      [good, { ...setup.system, readText: unread }],
      ['', setup.system],
      [good.slice(0, 20), setup.system],
    ] as const) {
      files.set(prior, text);
      const seen = [...files];
      const place = { ...setup, system };
      expect((await run(rememberBlock(place, 'kit-block', '/b', 'new'))).kind).toBe('failure');
      expect((await run(rememberAbsent(place, '/none'))).kind).toBe('failure');
      const merged = mergeFile(place, '/c.json', (doc) => Object.assign(doc, { a: 1 }), 'kit');
      expect((await run(merged)).kind).toBe('failure');
      expect(await removeAll(place)).toBe('failure');
      expect([...files]).toStrictEqual(seen);
    }
    files.set(prior, good);
    expect(await removeAll(setup)).toBe('ok');
    expect(files.get('/a')).toBe('mine = 1\n');
  });

  it('[BLH-06] keys that were moved outside the markers stay with a failure line and their record until they are gone (invalid, exceptional)', async () => {
    const moved = '# >>> better-effect kit\n# <<< better-effect kit\nours = 1\n';
    const { setup, files, lines } = memorySetup({ '/a': moved });
    await run(rememberBlock(setup, 'kit-block', '/a', undefined));
    const kept = await run(savedBlocks(setup, 'kit-block'));
    const removal: BlockRemoval = {
      ...REMOVAL,
      texts: new Map([['/a', moved]]),
      without: (text) => text.replaceAll(/# (?:>>>|<<<).*\n/gu, ''),
    };
    expect((await run(removeBlocks(setup, removal))).kind).toBe('ok');
    expect(setup.report.failed).toBe(true);
    expect(lines.at(-1)).toContain(
      'FAIL Kit (/a is left as it is: it has settings of the director outside its markers',
    );
    expect(files.get('/a')).toBe(moved);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(kept);
    const empty = moved.replace('ours = 1\n', '');
    files.set('/a', empty);
    await run(removeBlocks(setup, { ...removal, texts: new Map([['/a', empty]]) }));
    expect(files.get('/a')).toBe('\n');
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(ok(new Map()));
  });

  it('[BLH-07] two names of one real file are removed once with the saved text, and both records go (valid, exceptional)', async () => {
    const block = `${BLOCK}a = 1\n`;
    const { setup, files, lines } = memorySetup({ '/real': block, '/link': block });
    await run(rememberBlock(setup, 'kit-block', '/link', undefined));
    await run(rememberBlock(setup, 'kit-block', '/real', 'mine = 1\n'));
    const realPath = (file: string) => ok(file === '/link' ? '/real' : file);
    const aliased = { ...setup, system: { ...setup.system, realPath } };
    const texts = wholeTexts(aliased, 'Kit', ['/link', '/real', '/link']);
    expect([...(texts?.keys() ?? [])]).toStrictEqual(['/link']);
    await run(removeBlocks(aliased, { ...REMOVAL, texts: texts ?? new Map() }));
    expect(files.get('/link')).toBe('a = 1\nmine = 1\n');
    expect(lines).toStrictEqual(['changed: removed Kit (/link)']);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(ok(new Map()));
  });

  it('[BLH-08] a list of paths keeps the first name of each real path, and a path that cannot be resolved keeps itself (valid, invalid, exceptional)', () => {
    const realPath = (file: string) =>
      file === '/gone' ? DENIED : ok(file.replace('/link', '/real'));
    expect(uniqueByRealPath(['/link', '/gone', '/real', '/gone', '/b'], realPath)).toStrictEqual([
      '/link',
      '/gone',
      '/b',
    ]);
    expect(uniqueByRealPath([], realPath)).toStrictEqual([]);
  });

  it('[BLH-09] two names of one file with different saved texts keep the file and both records (invalid, exceptional)', async () => {
    const block = `${BLOCK}a = 1\n`;
    const { setup, files, lines } = memorySetup({ '/real': block });
    await run(rememberBlock(setup, 'kit-block', '/link', 'mine = 1\n'));
    await run(rememberBlock(setup, 'kit-block', '/real', 'mine = 2\n'));
    const kept = await run(savedBlocks(setup, 'kit-block'));
    const realPath = (file: string) => ok(file === '/link' ? '/real' : file);
    const aliased = { ...setup, system: { ...setup.system, realPath } };
    await run(removeBlocks(aliased, { ...REMOVAL, texts: new Map([['/real', block]]) }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('FAIL Kit (/link and /real are one file');
    expect(lines[0]).toContain('saved settings differ');
    expect(files.get('/real')).toBe(block);
    expect(await run(savedBlocks(setup, 'kit-block'))).toStrictEqual(kept);
  });
});
