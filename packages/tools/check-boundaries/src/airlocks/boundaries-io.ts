import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { errorMessage } from '@better-effect/kernel/guards';
import { airlock, run, unwrap } from '@better-effect/kernel';
import type { Airlock, Result } from '@better-effect/kernel';
import { readJsonFile } from '@better-effect/tools-io';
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

function exportedGraph(cwd: string): unknown {
  const directory = mkdtempSync(path.join(tmpdir(), GRAPH_DIRECTORY_PREFIX));
  try {
    const file = path.join(directory, GRAPH_FILE);
    execFileSync('pnpm', ['nx', 'graph', `--file=${file}`], {
      cwd,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return unwrap(readJsonFile(file));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export async function exportGraph(cwd: string): Promise<Result<unknown, BoundaryCheckError>> {
  return run(door(() => exportedGraph(cwd)));
}
