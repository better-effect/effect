import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { err, ok, run } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { PLAIN_GIT, gitProgramOf } from '../src/index.ts';

interface World {
  readonly root: string;
  readonly shim: string;
  readonly real: string;
  readonly finder: string;
  readonly calls: ExecInput[];
}

function fileAt(...parts: readonly string[]): string {
  const file = path.join(...parts);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '');
  return file;
}

function worldOf(): World {
  const root = mkdtempSync(path.join(tmpdir(), 'git-program-'));
  return {
    root,
    shim: fileAt(root, 'bin', 'git'),
    real: fileAt(root, 'xcode', 'git'),
    finder: fileAt(root, 'bin', 'xcrun'),
    calls: [],
  };
}

function answering(world: World, answer: Partial<ExecOutput> | 'late'): Exec {
  return (input) => async () => {
    world.calls.push(input);
    return Promise.resolve(
      answer === 'late'
        ? err(new ExecError({ message: 'no end', command: [input.command], reason: 'timeout' }))
        : ok({ code: 0, stdout: '', stderr: '', ...answer }),
    );
  };
}

async function programOf(
  world: World,
  answer: Partial<ExecOutput> | 'late',
  over: { readonly folders?: readonly string[]; readonly finder?: string } = {},
) {
  const folders = over.folders ?? [path.join(world.root, 'none'), path.join(world.root, 'bin')];
  const found = await run(
    gitProgramOf({
      exec: answering(world, answer),
      env: { PATH: folders.join(path.delimiter) },
      shim: world.shim,
      finder: over.finder ?? world.finder,
    }),
  );
  return found.kind === 'ok' ? found.value : found.kind;
}

describe('git program: unit tests generated from this BDD description: Given a PATH whose first git is the start program of Apple, When the runner asks for the git program, Then it asks the finder once and gets the real program (ZGPR-01), another git on the PATH, no PATH or a host with no finder keeps the plain name and starts nothing (ZGPR-02), and a finder that fails, is late, prints the start program, a relative path, another program or a file that is missing keeps the plain name (ZGPR-03)', () => {
  const held: { world: World | undefined } = { world: undefined };
  const worldNow = (): World => {
    held.world ??= worldOf();
    return held.world;
  };
  beforeEach(() => {
    held.world = worldOf();
  });
  afterEach(() => {
    rmSync(worldNow().root, { recursive: true, force: true });
  });

  it('[ZGPR-01] the finder names the real program behind the start program (valid)', async () => {
    const world = worldNow();
    expect(await programOf(world, { stdout: `${world.real}\n` })).toStrictEqual([world.real]);
    expect(world.calls.map((call) => [call.command, ...call.args])).toStrictEqual([
      [world.finder, '--find', 'git'],
    ]);
  });

  it('[ZGPR-02] another first git, an empty PATH and a missing finder keep the plain name with no start (invalid)', async () => {
    const world = worldNow();
    const answer = { stdout: `${world.real}\n` };
    const other = [path.dirname(world.real), path.dirname(world.shim)];
    expect(await programOf(world, answer, { folders: other })).toStrictEqual(PLAIN_GIT);
    expect(await programOf(world, answer, { folders: [] })).toStrictEqual(PLAIN_GIT);
    const finder = path.join(world.root, 'no-finder');
    expect(await programOf(world, answer, { finder })).toStrictEqual(PLAIN_GIT);
    expect(world.calls).toStrictEqual([]);
  });

  it('[ZGPR-03] a finder that fails, is late or prints no usable program keeps the plain name (exceptional)', async () => {
    const world = worldNow();
    const bad: readonly (Partial<ExecOutput> | 'late')[] = [
      'late',
      { code: 1, stdout: `${world.real}\n` },
      { stdout: '' },
      { stdout: `${world.shim}\n` },
      { stdout: 'xcode/git\n' },
      { stdout: `${world.finder}\n` },
      { stdout: `${path.join(world.root, 'gone', 'git')}\n` },
    ];
    for (const answer of bad) expect(await programOf(world, answer)).toStrictEqual(PLAIN_GIT);
  });
});
