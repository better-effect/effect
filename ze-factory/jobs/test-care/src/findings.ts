import { otherTraceOf } from '@better-effect/zf-model/trace-ids';

export interface Finding {
  readonly key: string;
  readonly title: string;
  readonly group: string;
  readonly proof: string;
}
export function finding(identity: readonly string[], title: string, proof: string): Finding {
  const key = otherTraceOf('test-care', JSON.stringify(identity)).traceID;
  return { key, group: key, title, proof };
}
const DECLARATION = Object.freeze(
  /^(?:export )?(?:declare )?(?:async |abstract )?(?:const|let|class|type|function|enum|interface) ([$A-Z_a-z][$\w]*)/u,
);
const TEST_CASE = Object.freeze(
  /^\s*(?:describe|it|test)(?:\.(?:skip|todo))?\(\s*['"`]([^'"`]+)['"`]/u,
);
interface Removal {
  readonly path: string;
  readonly sha: string;
}
function production(path: string, sha: string): boolean {
  return path !== '' && !/\.(?:spec|test)\.ts$/u.test(path) && /^[a-f0-9]{40}$/u.test(sha);
}
function removalsOf(patch: string): Map<string, Removal> {
  const removed = new Map<string, Removal>();
  let sha = '';
  let path = '';
  for (const line of patch.split('\n')) {
    if (line.startsWith('commit ')) {
      sha = line.slice(7);
      path = '';
    }
    if (line.startsWith('--- a/')) path = line.slice(6);
    if (!line.startsWith('-export ') || !production(path, sha)) continue;
    const name = DECLARATION.exec(line.slice(1))?.[1];
    if (name !== undefined && !removed.has(name)) removed.set(name, { path, sha });
  }
  return removed;
}

function declarationOf(source: string): string {
  return DECLARATION.exec(source)?.[1] ?? '';
}

function casesOf(
  lines: string,
  removed: Map<string, Removal>,
): readonly { path: string; line: string; title: string }[] {
  const cases: { path: string; line: string; title: string }[] = [];
  for (const text of lines.split('\n')) {
    const [, path, line, source] = /^(.+?\.ts):(\d+):(.*)$/u.exec(text) ?? [];
    if (path === undefined || line === undefined || source === undefined) continue;
    if (!/\.(?:test|spec)\.ts$/u.test(path)) {
      removed.delete(declarationOf(source));
      continue;
    }
    const title = TEST_CASE.exec(source)?.[1];
    if (title !== undefined) cases.push({ path, line, title });
  }
  return cases;
}

export function obsoleteOf(
  history: { readonly patch: string; readonly lines: string },
  main: string,
): readonly Finding[] {
  const removed = removalsOf(history.patch);
  const cases = casesOf(history.lines, removed);
  const found = new Map<string, Finding>();
  for (const { path, line, title } of cases) {
    for (const word of title.replace(/^\[[^\]]+\]\s*/u, '').match(/[$A-Z_a-z][$\w]*/gu) ?? []) {
      const removal = removed.get(word);
      if (!removal) continue;
      const hit = finding(
        [path, title, word, removal.sha],
        `Review the test of ${word} in ${path}`,
        `${path}:${line} — ${title}\n${removal.sha} removed the declaration of ${word} from ${removal.path}. No matching source declaration was found at ${main}.`,
      );
      found.set(hit.key, hit);
    }
  }
  return [...found.values()];
}
