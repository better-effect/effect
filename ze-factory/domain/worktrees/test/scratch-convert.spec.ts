import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { fakeGit, rawLine } from '@better-effect/zf-testkit';
import { conversionReason, settingsOf } from '../src/scratch-convert.ts';
import type { RawEntry } from '../src/scratch-raw.ts';
import { rawEntriesOf } from '../src/scratch-raw.ts';

const PATH = '/main/.worktrees/scratch/run-1/red-review-7-scratch';
const STAGED = { path: PATH, index: `/fake-stage${PATH}/index` };

function entriesOf(...lines: readonly string[]): readonly RawEntry[] {
  return rawEntriesOf(lines.join('')) ?? [];
}

function attrs(...rows: readonly (readonly [string, string, string])[]): string {
  return rows.map(([file, name, value]) => `${file}\0${name}\0${value}\0`).join('');
}

const PLAIN = attrs(
  ['x.txt', 'filter', 'unspecified'],
  ['x.txt', 'ident', 'unspecified'],
  ['x.txt', 'working-tree-encoding', 'unspecified'],
  ['x.txt', 'eol', 'unspecified'],
  ['x.txt', 'text', 'unspecified'],
);

async function reasonOf(
  seed: Parameters<typeof fakeGit>[0],
  lines: readonly string[] = [rawLine({ path: 'x.txt' })],
): Promise<{ readonly reason: string | undefined; readonly git: ReturnType<typeof fakeGit> }> {
  const git = fakeGit(seed);
  const outcome = await run(conversionReason(git, STAGED, entriesOf(...lines)));
  return { reason: outcome.kind === 'ok' ? outcome.value : 'not ok', git };
}

function withRow(name: string, value: string): string {
  return PLAIN.replace(`${name}\0unspecified`, `${name}\0${value}`);
}

describe('conversionReason: unit tests generated from this BDD description. Given the changed regular files of a staged scratch, the attributes that git check-attr reports for them in the work tree and at the base commit, and core.autocrlf and core.eol. When the runner asks whether a restore of the raw bytes could convert them again. Then core.autocrlf true or any other value but a false word and input keeps the scratch, because input converts only on the way into the index, a filter, ident or working-tree-encoding attribute that is set to a value keeps it, an eol attribute with any value keeps it, a text attribute that is set or auto keeps it only beside core.eol=crlf, and a path with none of these does not. A failed or broken read keeps it, and a scratch with no changed regular file asks nothing.', () => {
  it('[ADCV-01] a path with no conversion rule and no crlf config gives no reason, and the work tree and the base are both asked (valid)', async () => {
    const { reason, git } = await reasonOf({ attributes: { [PATH]: PLAIN } });
    expect(reason).toBeUndefined();
    const asked = git.calls.filter((call) => call.method === 'checkAttributes');
    expect(asked.map((call) => call.args)).toStrictEqual([
      [PATH, ['x.txt'], null],
      [PATH, ['x.txt'], 'HEAD'],
    ]);
    expect(
      git.calls.filter((call) => call.method === 'configValue').map((call) => call.args[1]),
    ).toStrictEqual(['core.autocrlf', 'core.eol']);
  });

  it('[ADCV-02] core.autocrlf true or any value but a false word and input keeps the scratch, and false, no, off, 0, input and unset do not (invalid, valid)', async () => {
    for (const value of ['true', 'TRUE', 'yes', 'garbage', '']) {
      const { reason } = await reasonOf({
        attributes: { [PATH]: PLAIN },
        config: { 'core.autocrlf': value },
      });
      expect(reason, value).toBe(
        `${PATH} sits in a repository whose core.autocrlf is ${value}, which converts line ends when a file is restored`,
      );
    }
    for (const value of ['false', 'no', 'off', '0', 'FALSE', 'input', 'Input']) {
      const { reason } = await reasonOf({
        attributes: { [PATH]: PLAIN },
        config: { 'core.autocrlf': value },
      });
      expect(reason, value).toBeUndefined();
    }
  });

  it('[ADCV-03] a filter, ident or working-tree-encoding attribute with a value keeps the scratch, and unset or unspecified does not (invalid, valid)', async () => {
    for (const name of ['filter', 'ident', 'working-tree-encoding']) {
      for (const value of ['lfs', 'set', 'UTF-16']) {
        const { reason } = await reasonOf({ attributes: { [PATH]: withRow(name, value) } });
        expect(reason, `${name} ${value}`).toBe(
          `${PATH} has a ${name} rule on x.txt that converts bytes when a patch is restored`,
        );
      }
      const unset = await reasonOf({ attributes: { [PATH]: withRow(name, 'unset') } });
      expect(unset.reason, name).toBeUndefined();
    }
  });

  it('[ADCV-04] an eol attribute with any value keeps the scratch (invalid)', async () => {
    for (const value of ['crlf', 'lf', 'set', 'unset']) {
      const { reason } = await reasonOf({ attributes: { [PATH]: withRow('eol', value) } });
      expect(reason, value).toBe(
        `${PATH} has a eol rule on x.txt that converts bytes when a patch is restored`,
      );
    }
  });

  it('[ADCV-05] a text attribute that is set or auto keeps the scratch beside core.eol=crlf only, and unset, unspecified or another core.eol do not (invalid, valid)', async () => {
    for (const value of ['set', 'auto']) {
      const crlf = await reasonOf({
        attributes: { [PATH]: withRow('text', value) },
        config: { 'core.eol': 'CRLF' },
      });
      expect(crlf.reason, value).toBe(
        `${PATH} has a text rule on x.txt that converts bytes when a patch is restored`,
      );
      const lf = await reasonOf({
        attributes: { [PATH]: withRow('text', value) },
        config: { 'core.eol': 'lf' },
      });
      expect(lf.reason, value).toBeUndefined();
      const unset = await reasonOf({ attributes: { [PATH]: withRow('text', value) } });
      expect(unset.reason, value).toBeUndefined();
    }
    const off = await reasonOf({
      attributes: { [PATH]: withRow('text', 'unset') },
      config: { 'core.eol': 'crlf' },
    });
    expect(off.reason).toBeUndefined();
  });

  it('[ADCV-06] a rule that only the base commit reports keeps the scratch (invalid)', async () => {
    const { reason } = await reasonOf({
      attributes: { [PATH]: PLAIN, [`${PATH}|HEAD`]: withRow('ident', 'set') },
    });
    expect(reason).toBe(
      `${PATH} has a ident rule on x.txt that converts bytes when a patch is restored`,
    );
  });

  it('[ADCV-07] a symlink, a deletion and a gitlink are no changed regular file, so nothing is asked and no reason is given (valid)', async () => {
    const { reason, git } = await reasonOf({}, [
      rawLine({ path: 'l', status: 'A', oldMode: '000000', newMode: '120000' }),
      rawLine({ path: 'gone', status: 'D', oldMode: '100644', newMode: '000000' }),
    ]);
    expect(reason).toBeUndefined();
    expect(git.calls).toStrictEqual([]);
  });

  it('[ADCV-08] a failed config read, a failed attribute read at the work tree or at the base, and a broken output keep the scratch with a reason (exceptional)', async () => {
    const config = fakeGit({ attributes: { [PATH]: PLAIN } });
    config.failNext('configValue', 'broken');
    expect(
      await run(conversionReason(config, STAGED, entriesOf(rawLine({ path: 'x.txt' })))),
    ).toStrictEqual({
      kind: 'ok',
      value: `the config of ${PATH} cannot be read: broken`,
    });
    const work = fakeGit({ attributes: { [PATH]: PLAIN } });
    work.failNext('checkAttributes', 'broken');
    expect(
      await run(conversionReason(work, STAGED, entriesOf(rawLine({ path: 'x.txt' })))),
    ).toStrictEqual({
      kind: 'ok',
      value: `the attributes of ${PATH} cannot be read: broken`,
    });
    const broken = await reasonOf({ attributes: { [PATH]: 'x.txt\0filter\0' } });
    expect(broken.reason).toBe(`the attributes of ${PATH} cannot be parsed`);
  });

  it('[ADCV-09] settingsOf reads triples of path, attribute and value, an empty text as none, and refuses a text that is cut (valid, invalid)', () => {
    expect(settingsOf('')).toStrictEqual([]);
    expect(settingsOf(attrs(['a b', 'eol', 'lf']))).toStrictEqual([
      { path: 'a b', attribute: 'eol', value: 'lf' },
    ]);
    expect(settingsOf('a\0eol\0')).toBeUndefined();
  });
});
