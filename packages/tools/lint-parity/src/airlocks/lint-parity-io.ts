import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { airlock, err, ok, run } from '@better-effect/kernel';
import type { Airlock, Result } from '@better-effect/kernel';
import { LintParityError } from '../errors.ts';
import { MAX_OUTPUT } from '../model.ts';

export interface DirectoryEntry {
  readonly name: string;
  readonly isDirectory: boolean;
}

export interface ExecOutput {
  readonly stdout: string;
  readonly stderr: string;
}

type Answer<A> = Promise<Result<A, LintParityError>>;

function reasonOf(thrown: unknown): string {
  return thrown instanceof Error ? thrown.message : String(thrown);
}

function outcomeMessage(result: Result<unknown, LintParityError>): string {
  if (result.kind === 'failure') return result.error.message;
  if (result.kind === 'defect') return reasonOf(result.defect);
  if (result.kind === 'aborted') return reasonOf(result.reason);
  return '';
}

const door: Airlock<LintParityError> = Object.freeze(
  airlock({
    classify: (thrown) => new LintParityError({ message: reasonOf(thrown) }),
    retryOnError: false,
  }),
);

export async function readTextFile(file: string): Answer<string> {
  return await run(door(async () => await readFile(file, 'utf8')));
}

export async function writeTextFile(file: string, text: string): Answer<void> {
  return await run(
    door(async () => {
      await writeFile(file, text);
    }),
  );
}

export async function makeDirectory(dir: string): Answer<void> {
  return await run(
    door(async () => {
      await mkdir(dir, { recursive: true });
    }),
  );
}

export async function copyDirectory(from: string, to: string): Answer<void> {
  return await run(
    door(async () => {
      await cp(from, to, { recursive: true });
    }),
  );
}

export async function listEntries(dir: string): Answer<readonly DirectoryEntry[]> {
  return await run(
    door(async () =>
      (await readdir(dir, { withFileTypes: true })).map((entry) => ({
        name: entry.name,
        isDirectory: entry.isDirectory(),
      })),
    ),
  );
}

export async function realPath(file: string): Answer<string> {
  return await run(door(async () => await realpath(file)));
}

export async function resolveModule(fromFile: string, specifier: string): Answer<string> {
  return await run(door(() => createRequire(fromFile).resolve(specifier)));
}

export async function parseJson(text: string, label: string): Answer<unknown> {
  const parsed = await run(door((): unknown => JSON.parse(text)));
  if (parsed.kind === 'ok') return parsed;
  return err(new LintParityError({ message: `${label}: ${outcomeMessage(parsed)}` }));
}

export async function execHost(
  bin: string,
  args: readonly string[],
  cwd: string,
): Answer<ExecOutput> {
  const executed = await run(
    door(() =>
      spawnSync(bin, [...args], {
        cwd,
        encoding: 'utf8',
        maxBuffer: MAX_OUTPUT,
      }),
    ),
  );
  if (executed.kind !== 'ok') return executed;
  const { error, stdout, stderr } = executed.value;
  if (error !== undefined) {
    return err(new LintParityError({ message: `could not run ${bin}: ${error.message}` }));
  }
  return ok({ stdout, stderr });
}
