import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const GATES_STEP = /run: pnpm nx run-many -t (?<targets>[\w,-]+) -p tools --output-style=static/gu;
const KNOWN_GATE = 'format-check';
const NESTED_RUN = 'nx run ';
const NO_NESTED_DEPENDENCIES = '--excludeTaskDependencies';

type JSONValue = Readonly<Record<string, unknown>>;

function readText(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8');
}

function recordOf(value: unknown): JSONValue {
  return isRecord(value) ? value : {};
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function gateNames(): readonly string[] {
  const steps = [...readText('.github/workflows/ci.yml').matchAll(GATES_STEP)]
    .map((match) => (match.groups?.['targets'] ?? '').split(','))
    .filter((names) => names.includes(KNOWN_GATE));
  assert.equal(steps.length, 1, 'ci.yml has no single step for the repository gates');
  return steps.flat();
}

const project: unknown = JSON.parse(readText('tools/project.json'));
const targets = recordOf(recordOf(project)['targets']);

const nestedGates = gateNames().filter((name) =>
  textOf(recordOf(recordOf(targets[name])['options'])['command']).startsWith(NESTED_RUN),
);

function buildsFirst(target: unknown): boolean {
  const dependencies = recordOf(target)['dependsOn'];
  return (
    Array.isArray(dependencies) &&
    dependencies.some((entry: unknown) => recordOf(entry)['target'] === 'build')
  );
}

describe('the repository gates that start a second task run', () => {
  it('[NTR-01] start it without the dependencies of its target, so it restores no output that another task reads', () => {
    expect(nestedGates).toContain('banned-words');
    const restoring = nestedGates.filter(
      (name) =>
        !textOf(recordOf(recordOf(targets[name])['options'])['args'])
          .split(' ')
          .includes(NO_NESTED_DEPENDENCIES),
    );
    expect(restoring).toStrictEqual([]);
  });

  it('[NTR-02] build the packages that the second run needs in the first run', () => {
    expect(nestedGates).toContain('banned-words');
    expect(nestedGates.filter((name) => !buildsFirst(targets[name]))).toStrictEqual([]);
  });
});
