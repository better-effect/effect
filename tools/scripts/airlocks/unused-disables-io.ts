import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { airlock, run, unwrap } from '@better-effect/core';
import type { Airlock, Result } from '@better-effect/core';
import { Rslint } from '@rslint/core';
import { UnusedDisablesSetupError } from '../unused-disables-error.ts';
import type { DirectiveLinter, UnusedDisablesIo } from '../unused-disables-report.ts';
import { DIRECTIVE_PREFIX } from '../unused-disables.ts';
import { git, gitSucceeds } from './git.ts';

export const CANDIDATE_TEXT = `${DIRECTIVE_PREFIX}disable`;

const CANDIDATE_ARGS: readonly string[] = ['-e', CANDIDATE_TEXT, '--', '*.ts'];
const NUL = '\0';

const firstLine = (thrown: unknown): string =>
  String(thrown instanceof Error ? thrown.message : thrown).split('\n')[0] ?? '';

const setup: Airlock<UnusedDisablesSetupError> = airlock({
  classify: (thrown) => new UnusedDisablesSetupError({ message: firstLine(thrown) }),
  retryOnError: false,
});

export async function attempt<T>(
  work: () => Promise<T>,
): Promise<Result<T, UnusedDisablesSetupError>> {
  return run(setup(work));
}

export async function candidateFiles(
  root: string,
): Promise<Result<readonly string[], UnusedDisablesSetupError>> {
  return attempt(async () => {
    const any = unwrap(await gitSucceeds(root, ['grep', '-q', ...CANDIDATE_ARGS]));
    if (!any) return [];
    const listed = unwrap(await git(root, ['grep', '-l', '-z', ...CANDIDATE_ARGS]));
    return listed.split(NUL).filter((file) => file !== '');
  });
}

function linterOver(engine: Rslint, root: string): DirectiveLinter {
  return {
    lintText: async (text, filePath) => {
      const results = await engine.lintText(text, { filePath: path.resolve(root, filePath) });
      return results.flatMap(({ messages }) =>
        messages.map(({ ruleId, line }) => ({ ruleId, line })),
      );
    },
    close: async () => engine.close(),
  };
}

export async function startEngine(
  root: string,
): Promise<Result<DirectiveLinter, UnusedDisablesSetupError>> {
  return run(setup(() => linterOver(new Rslint({ cwd: root }), root)));
}

export function repositoryIo(root: string): UnusedDisablesIo {
  return {
    candidateFiles: async () => unwrap(await candidateFiles(root)),
    readText: async (file) => readFile(path.join(root, file), 'utf8'),
    startEngine: async () => unwrap(await startEngine(root)),
  };
}
