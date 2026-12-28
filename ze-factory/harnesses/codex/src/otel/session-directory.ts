import { join } from 'node:path';
import {
  headDirectory,
  SESSION_NAME,
  sessionRootsOf,
} from '@better-effect/zf-harness-contract/otel';
import type { Env, SessionDirectory, SessionFiles } from '@better-effect/zf-harness-contract/otel';
import { CODEX_FOLDER, CODEX_HOME_VARIABLE } from '../binary.ts';

export function codexSessionRoots(env: Env, userHome: string): readonly string[] {
  const harness = { id: 'codex', variable: CODEX_HOME_VARIABLE, folder: CODEX_FOLDER };
  return sessionRootsOf(harness, env, userHome);
}

export const CODEX_DAY_FOLDERS = 31;

const YEAR_NAME: Readonly<RegExp> = Object.freeze(/^\d{4}$/u);
const PART_NAME: Readonly<RegExp> = Object.freeze(/^\d{2}$/u);

function newestFirst(
  files: SessionFiles,
  folder: string,
  name: Readonly<RegExp>,
): readonly string[] {
  if (!files.exists(folder)) return [];
  return files
    .list(folder)
    .filter((each) => name.test(each))
    .toSorted()
    .toReversed();
}

export function dayFolders(
  files: SessionFiles,
  home: string,
  root = join(home, CODEX_FOLDER, 'sessions'),
): readonly string[] {
  return newestFirst(files, root, YEAR_NAME)
    .flatMap((year) =>
      newestFirst(files, join(root, year), PART_NAME).flatMap((month) =>
        newestFirst(files, join(root, year, month), PART_NAME).map((day) =>
          join(root, year, month, day),
        ),
      ),
    )
    .slice(0, CODEX_DAY_FOLDERS);
}

export const codexSessionDirectory: SessionDirectory = (files, home, session, _now, root) => {
  if (!SESSION_NAME.test(session)) return undefined;
  return headDirectory(
    files,
    dayFolders(files, home, root)
      .flatMap((folder) => files.list(folder).map((name) => join(folder, name)))
      .find((file) => file.endsWith(`${session}.jsonl`)),
  );
};
