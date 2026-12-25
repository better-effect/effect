import { err, ok, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import {
  envSet,
  envUnset,
  mergeFile,
  mergeIfPresent,
  parseLine,
  priorHomeOf,
  priorOf,
  rememberAbsent,
  restoreText,
  SetupError,
} from '../src/otel/index.ts';
import type { Doc, Prior } from '../src/otel/index.ts';
import { memorySetup } from '../src/testkit/memory-system.ts';

const FILE = '/home/kit/.pi/settings.json';
const TOML = '/home/kit/.pi/config.toml';
const PRIOR = '/home/kit/.better-effect/otel/prior.json';
const HOME = priorHomeOf('pi', FILE, undefined);
const WANT = { PI_OTEL: '1' };

const set = (doc: Doc, prior: Prior): void => {
  envSet(doc, prior, WANT, HOME);
};
const unset = (doc: Doc, prior: Prior): void => {
  envUnset(doc, prior, WANT, HOME);
};

function created(text: string | undefined): readonly string[] {
  return Object.keys(priorOf(parseLine(text ?? '{}'))['created'] ?? {});
}

describe('created files: unit tests generated from this BDD description: Given an enable that writes a settings file or a text file and a disable that gives it back, When the file was absent before the enable, was there with other content, or got other content after the enable, Then a file that the enable created is removed by the disable when nothing else is in it and its mark leaves the prior file (CRF-01), a file that existed is given back byte for byte and gets no mark (CRF-02), a file that got other content after the enable stays with that content and loses its mark (CRF-03), and the text helpers remove a created blank file, write a created file that is not blank, write a file that was not created, and fail on nothing when the file is already gone (CRF-04), and a created file that is a file link now is written and never removed (CRF-05)', () => {
  it('[CRF-01] a settings file that the enable created is removed by the disable and its mark is forgotten (valid)', async () => {
    const bed = memorySetup({});
    await run(mergeFile(bed.setup, FILE, set, 'env'));
    expect(bed.files.has(FILE)).toBe(true);
    expect(created(bed.files.get(PRIOR))).toStrictEqual([FILE]);
    await run(mergeFile(bed.setup, FILE, set, 'env'));
    expect(created(bed.files.get(PRIOR))).toStrictEqual([FILE]);
    await run(mergeIfPresent(bed.setup, FILE, unset, 'removed env'));
    expect(bed.files.has(FILE)).toBe(false);
    expect(created(bed.files.get(PRIOR))).toStrictEqual([]);
    expect(bed.lines).toStrictEqual([`changed: env (${FILE})`, `changed: removed env (${FILE})`]);
  });

  it('[CRF-02] a settings file that existed is given back byte for byte and gets no mark (valid)', async () => {
    const seed = '{\n  "theme": "dark"\n}\n';
    const bed = memorySetup({ [FILE]: seed });
    await run(mergeFile(bed.setup, FILE, set, 'env'));
    expect(created(bed.files.get(PRIOR))).toStrictEqual([]);
    await run(mergeIfPresent(bed.setup, FILE, unset, 'removed env'));
    expect(bed.files.get(FILE)).toBe(seed);
  });

  it('[CRF-03] a created settings file that got other keys stays with them and loses its mark, and a disable on a missing file does nothing (exceptional)', async () => {
    const bed = memorySetup({});
    await run(mergeFile(bed.setup, FILE, set, 'env'));
    bed.files.set(FILE, '{\n  "env": {\n    "PI_OTEL": "1"\n  },\n  "theme": "dark"\n}\n');
    await run(mergeIfPresent(bed.setup, FILE, unset, 'removed env'));
    expect(parseLine(bed.files.get(FILE) ?? '')).toStrictEqual({ theme: 'dark' });
    expect(created(bed.files.get(PRIOR))).toStrictEqual([]);
    const missing = memorySetup({});
    await run(mergeIfPresent(missing.setup, FILE, unset, 'removed env'));
    expect([...missing.files.keys()]).toStrictEqual([]);
  });

  it('[CRF-04] the text helpers remove a created blank file, write a created file that is not blank and a file that was not created, keep the mark when the removal fails, and accept a file that is already gone (valid, invalid, exceptional)', async () => {
    const bed = memorySetup({});
    await run(rememberAbsent(bed.setup, TOML));
    bed.files.set(TOML, 'block\n');
    await run(rememberAbsent(bed.setup, TOML));
    expect(created(bed.files.get(PRIOR))).toStrictEqual([TOML]);
    await run(restoreText(bed.setup, TOML, '\n', 'removed block'));
    expect(bed.files.has(TOML)).toBe(false);
    expect(created(bed.files.get(PRIOR))).toStrictEqual([]);
    const kept = memorySetup({});
    await run(rememberAbsent(kept.setup, TOML));
    kept.files.set(TOML, 'block\n');
    await run(restoreText(kept.setup, TOML, 'user = 1\n', 'removed block'));
    expect(kept.files.get(TOML)).toBe('user = 1\n');
    expect(created(kept.files.get(PRIOR))).toStrictEqual([]);
    const held = memorySetup({});
    await run(rememberAbsent(held.setup, TOML));
    held.files.set(TOML, 'block\n');
    const denied = err(new SetupError({ message: 'denied', code: 1 }));
    const system = { ...held.setup.system, removePath: () => denied };
    const failed = await run(restoreText({ ...held.setup, system }, TOML, '', 'removed block'));
    expect(failed.kind).toBe('failure');
    expect(created(held.files.get(PRIOR))).toStrictEqual([TOML]);
    const plain = memorySetup({ [TOML]: 'block\n' });
    await run(rememberAbsent(plain.setup, TOML));
    expect(plain.files.has(PRIOR)).toBe(false);
    await run(restoreText(plain.setup, TOML, '', 'removed block'));
    expect(plain.files.get(TOML)).toBe('\n');
    const gone = memorySetup({});
    expect((await run(restoreText(gone.setup, TOML, '', 'removed block'))).kind).toBe('ok');
    expect([...gone.files.keys()]).toStrictEqual([TOML]);
  });

  it('[CRF-05] a created file that is a file link now is written and never removed, and its mark goes (valid, exceptional)', async () => {
    const bed = memorySetup({});
    await run(rememberAbsent(bed.setup, TOML));
    await run(mergeFile(bed.setup, FILE, set, 'env'));
    bed.files.set(TOML, 'block\n');
    const realPath = (file: string) => ok(file.replace(/config\.toml$|settings\.json$/u, 'moved'));
    const linked = { ...bed.setup, system: { ...bed.setup.system, realPath } };
    await run(restoreText(linked, TOML, '', 'removed block', [TOML, '/home/kit/.pi/moved']));
    await run(mergeIfPresent(linked, FILE, unset, 'removed env'));
    expect(bed.files.get(TOML)).toBe('\n');
    expect(bed.files.get(FILE)).toBe('{}\n');
    expect(created(bed.files.get(PRIOR))).toStrictEqual([]);
  });
});
