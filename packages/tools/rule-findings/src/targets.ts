import path from 'node:path';
import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { RuleFindingsError } from './errors.ts';
import type { HostName, ProjectFile } from './model.ts';

const PROJECT_ROOT = '{projectRoot}';
const SPACES: Readonly<RegExp> = Object.freeze(/\s+/);
const DIGITS: Readonly<RegExp> = Object.freeze(/^\d+$/);

function refused(message: string): SyncResult<never, RuleFindingsError> {
  return err(new RuleFindingsError({ message }));
}

function fieldOf(value: unknown, name: string): unknown {
  return isRecord(value) ? value[name] : undefined;
}

function lintCommands(project: unknown): readonly unknown[] {
  const options = fieldOf(fieldOf(fieldOf(project, 'targets'), 'lint'), 'options');
  const listed = fieldOf(options, 'commands') ?? [];
  const entries = isArray(listed) ? listed : [listed];
  return [
    fieldOf(options, 'command') ?? [],
    ...entries.map((entry) => (isRecord(entry) ? entry['command'] : entry)),
  ].flat();
}

function pathsOfCommand(host: HostName, command: string, folder: string): readonly string[] {
  const [name, ...words] = command.trim().split(SPACES);
  if (name !== host) return [];
  return words
    .filter((word) => !word.startsWith('-') && !DIGITS.test(word))
    .map((word) => word.replaceAll(PROJECT_ROOT, () => folder));
}

function pathsOfProject(
  host: HostName,
  file: ProjectFile,
): SyncResult<readonly string[], RuleFindingsError> {
  const parsed = parseJson(file.text);
  if (parsed.kind === 'defect') return parsed;
  if (parsed.kind === 'failure') {
    return refused(`${file.path} is not valid JSON: ${parsed.error.message}`);
  }
  const folder = path.posix.dirname(file.path);
  const paths: string[] = [];
  for (const command of lintCommands(parsed.value)) {
    if (typeof command !== 'string') {
      return refused(`${file.path} has a lint command that is no text`);
    }
    paths.push(...pathsOfCommand(host, command, folder));
  }
  return ok(paths);
}

export function lintPathsOf(
  host: HostName,
  projects: readonly ProjectFile[],
): SyncResult<readonly string[], RuleFindingsError> {
  const found = new Set<string>();
  for (const project of projects) {
    const paths = pathsOfProject(host, project);
    if (paths.kind !== 'ok') return paths;
    for (const entry of paths.value) found.add(entry);
  }
  return found.size === 0 ? refused(`no lint target gives ${host} a path`) : ok([...found]);
}
