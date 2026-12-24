import type { SessionFiles } from '../otel/index.ts';

export interface MemorySessions {
  readonly files: SessionFiles;
  readonly queries: string[];
}

function childrenOf(paths: readonly string[], folder: string): readonly string[] {
  const prefix = `${folder}/`;
  return [
    ...new Set(
      paths
        .filter((each) => each.startsWith(prefix))
        .map((each) => each.slice(prefix.length).split('/')[0] ?? ''),
    ),
  ].filter((name) => name !== '');
}

export function memorySessions(
  seed: Readonly<Record<string, string>>,
  answers: Readonly<Record<string, string>> = {},
): MemorySessions {
  const paths = Object.keys(seed);
  const queries: string[] = [];
  const files: SessionFiles = {
    exists: (target) =>
      Object.hasOwn(seed, target) || paths.some((each) => each.startsWith(`${target}/`)),
    list: (folder) => childrenOf(paths, folder),
    head: (file) => seed[file] ?? '',
    queryDirectory: (_database, sql) => {
      queries.push(sql);
      return answers[sql];
    },
  };
  return { files, queries };
}
