import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { isArray, isRecord, isString } from '@better-effect/kernel/guards';

type JSONValue = Readonly<Record<string, unknown>>;

export interface LintTarget {
  readonly name: string;
  readonly inputs: readonly unknown[];
  readonly dependsOn: readonly unknown[];
  readonly commands: readonly string[];
  readonly env: JSONValue;
}

function readJSON(root: string, relative: string): JSONValue {
  const parsed: unknown = JSON.parse(readFileSync(path.join(root, relative), 'utf8'));
  if (!isRecord(parsed)) assert.fail(`${relative} is not a JSON object`);
  return parsed;
}

function recordOf(value: unknown): JSONValue {
  return isRecord(value) ? value : {};
}

function listOf(value: unknown): readonly unknown[] {
  return isArray(value) ? value : [];
}

export function lintTargetOf(project: JSONValue, defaults: JSONValue): LintTarget | undefined {
  const { lint } = recordOf(project['targets']);
  if (!isRecord(lint)) return undefined;
  const options = { ...recordOf(defaults['options']), ...recordOf(lint['options']) };
  return {
    name: String(project['name']),
    inputs: listOf(lint['inputs'] ?? defaults['inputs']),
    dependsOn: listOf(lint['dependsOn'] ?? defaults['dependsOn']),
    commands: listOf(options['commands']).filter(isString),
    env: recordOf(options['env']),
  };
}

export function lintTargets(root: string): readonly LintTarget[] {
  const defaults = recordOf(recordOf(readJSON(root, 'nx.json')['targetDefaults'])['lint']);
  return execFileSync('git', ['ls-files', '--', 'project.json', '*/project.json'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => file !== '')
    .flatMap((file) => lintTargetOf(readJSON(root, file), defaults) ?? []);
}
