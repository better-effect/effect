import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { errorMessage } from '@better-effect/kernel/guards';
import { airlock, run } from '@better-effect/kernel';
import type { Airlock, Result } from '@better-effect/kernel';
import { mapIoError, readJsonFile, removePath } from '@better-effect/tools-io';
import { BoundaryCheckError } from '../errors.ts';

const GRAPH_DIRECTORY_PREFIX = 'be-graph-';
const GRAPH_FILE = 'graph.json';

const door: Airlock<BoundaryCheckError> = Object.freeze(
  airlock({
    classify: (thrown) =>
      new BoundaryCheckError({
        message: errorMessage(thrown),
      }),
    retryOnError: false,
  }),
);

function graphFolder(): string {
  return mkdtempSync(path.join(tmpdir(), GRAPH_DIRECTORY_PREFIX));
}

function spawnGraph(cwd: string, file: string): void {
  execFileSync('pnpm', ['nx', 'graph', `--file=${file}`], {
    cwd,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}

async function exportInto(
  folder: string,
  cwd: string,
): Promise<Result<unknown, BoundaryCheckError>> {
  const file = path.join(folder, GRAPH_FILE);
  const spawned = await run(
    door(() => {
      spawnGraph(cwd, file);
    }),
  );
  if (spawned.kind !== 'ok') return spawned;
  return mapIoError(
    readJsonFile(file),
    (error) => new BoundaryCheckError({ message: error.message }),
  );
}

export async function exportGraph(cwd: string): Promise<Result<unknown, BoundaryCheckError>> {
  const made = await run(door(graphFolder));
  if (made.kind !== 'ok') return made;
  const exported = await exportInto(made.value, cwd);
  removePath(made.value, true);
  return exported;
}
