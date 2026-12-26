import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { DEFAULT_GATE_EXECUTOR } from '@better-effect/zf-model';
import { API_REPORT_COMMAND, RED_REPOSITORY_COMMAND } from '../src/gate-ci-names.ts';
import {
  LINT_TYPES_AFFECTED_COMMAND,
  LINT_TYPES_REPOSITORY_COMMAND,
  RED_LINT_TYPES_COMMAND,
  VOCABULARY_COMMAND,
} from '../src/gate-parse.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const TEXT = readFileSync(path.join(ROOT, DEFAULT_GATE_EXECUTOR.workflow), 'utf8');
const CONFIG_FILE = path.join(ROOT, 'ze-factory/config/ze-factory.json');
const CLEAN_ROOM = 'clean-room';
const STAGES: Readonly<Record<string, 'red' | 'green' | 'both'>> = {
  vocabulary: 'both',
  [CLEAN_ROOM]: 'both',
  'red-repository': 'red',
  'red-lint-types': 'red',
  'lint-types-repository': 'green',
  'lint-types': 'green',
  'api-report': 'green',
};
const COMMANDS: Readonly<Record<string, readonly string[]>> = {
  vocabulary: VOCABULARY_COMMAND,
  'red-repository': RED_REPOSITORY_COMMAND,
  'red-lint-types': RED_LINT_TYPES_COMMAND,
  'lint-types-repository': LINT_TYPES_REPOSITORY_COMMAND,
  'lint-types': LINT_TYPES_AFFECTED_COMMAND,
  'api-report': API_REPORT_COMMAND,
};

const JOBS: Readonly<Record<string, readonly string[]>> = {
  affected: ['red-lint-types', 'lint-types'],
  repository: ['red-repository', 'lint-types-repository', 'vocabulary', 'api-report'],
  [CLEAN_ROOM]: [CLEAN_ROOM],
};

function jobsOf(text: string): Readonly<Record<string, readonly string[]>> {
  const [, jobs = ''] = text.split('\njobs:\n');
  const parts = jobs.split(/^ {2}(?=[a-z-]+:$)/mu).filter((part) => part !== '');
  return Object.fromEntries(
    parts.map((part) => [
      part.slice(0, part.indexOf(':')),
      [...part.matchAll(/- name: Runner gate (\S+)/gu)].map((found) => found[1] ?? ''),
    ]),
  );
}

function ciCleanRoomCommand(): string {
  const config: unknown = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
  const words = isRecord(config) ? config['cleanRoom'] : undefined;
  if (!Array.isArray(words)) return 'the config has no cleanRoom';
  const [program, ...args] = words.map((word) =>
    String(word).replace('{mainClone}', '..').replace('{present}', ''),
  );
  return [program, '--conditions=@better-effect/source', ...args].join(' ');
}

function jobTextOf(name: string): string {
  const [, rest = ''] = TEXT.split(`\n  ${name}:\n`);
  return rest.split(/^ {2}(?=\S)/mu)[0] ?? '';
}

function stepOf(text: string, name: string): readonly string[] {
  const lines = text.split('\n').map((line) => line.trim());
  const at = lines.indexOf(`- name: Runner gate ${name}`);
  if (at === -1) return [];
  const rest = lines.slice(at + 1);
  const end = rest.findIndex((line) => line === '' || line.startsWith('- '));
  return end === -1 ? rest : rest.slice(0, end);
}

describe('the workflow of the runner gates: unit tests generated from this BDD description: Given the workflow file that the CI executor starts, When its steps are read, Then each gate has one step with the mark and the exact command of the local gate (CIW-01), a step runs only in its stage and only after a good setup (CIW-02), the token can only read and only a gate branch starts the workflow (CIW-03), a name with no step gives nothing (CIW-04), and a newer push of the item cancels the older run, which has a time limit (CIW-05), and the lint and the type check of the affected projects start with the repository checks in another job and not after them (CIW-06), and the clean room runs the command of the config with the tool of main and passes only with its verdict (CIW-07, CIW-08)', () => {
  it('[CIW-01] each gate has a step with its mark and the command of the local gate (valid)', () => {
    for (const [name, command] of Object.entries(COMMANDS)) {
      const step = stepOf(TEXT, name);
      expect(step).toContain(`echo 'runner-gate: ${name}'`);
      expect(step).toContain('echo "runner-gate-root: $PWD"');
      expect(step).toContain(command.join(' '));
    }
  });

  it('[CIW-02] a step needs a good setup and runs only in its own stage (valid)', () => {
    for (const [name, stage] of Object.entries(STAGES)) {
      const condition = stepOf(TEXT, name).find((line) => line.startsWith('if:')) ?? '';
      expect(condition).toContain("!cancelled() && steps.setup.outcome == 'success'");
      expect(condition.includes("'zf-gates/red/'")).toBe(stage === 'red');
      expect(condition.includes("'zf-gates/green/'")).toBe(stage === 'green');
    }
  });

  it('[CIW-03] the workflow has a token that only reads, no secret and one trigger (invalid)', () => {
    expect(TEXT).toMatch(/^permissions:\n {2}contents: read\n\n/mu);
    expect(TEXT).not.toMatch(/: write|secrets\.|pull_request|workflow_dispatch/u);
    expect(TEXT).toContain("  push:\n    branches: ['zf-gates/**']\n");
  });

  it('[CIW-04] a name with no step gives no line (exceptional)', () => {
    expect(stepOf(TEXT, 'preflight')).toStrictEqual([]);
  });

  it('[CIW-05] one group for each gate branch cancels the older run, and the job has a time limit (valid)', () => {
    expect(TEXT).toContain(
      'concurrency:\n  group: runner-gates-${{ github.ref }}\n  cancel-in-progress: true\n',
    );
    expect(TEXT.match(/^ {4}timeout-minutes: 20$/gmu)).toHaveLength(3);
    expect(TEXT.match(/persist-credentials: false/gu)).toHaveLength(
      TEXT.match(/uses: actions\/checkout@/gu)?.length ?? 0,
    );
  });

  it('[CIW-06] the gates of the affected projects have their own job, no job waits for another, and no gate runs twice (valid, invalid)', () => {
    expect(jobsOf(TEXT)).toStrictEqual(JOBS);
    expect(TEXT).not.toMatch(/^ {4}needs:/mu);
    expect(jobsOf('name: x\n')).toStrictEqual({});
  });

  it('[CIW-07] the clean room runs the command of the config with the tool and the reference of main on the head, which is only read (valid)', () => {
    const job = jobTextOf(CLEAN_ROOM);
    expect(job).toContain('          ref: main\n');
    expect(job).toContain('          path: head\n');
    expect(job).not.toMatch(/actions\/cache|\.\/\.github|working-directory/u);
    const step = stepOf(TEXT, CLEAN_ROOM);
    expect(step).toContain(`echo 'runner-gate: ${CLEAN_ROOM}'`);
    expect(step).toContain('echo "runner-gate-root: $PWD/head"');
    expect(step).toContain('cd head');
    expect(step).toContain(`${ciCleanRoomCommand()} 2>&1 | tee "$RUNNER_TEMP/clean-room.log"`);
  });

  it('[CIW-08] a clean room that ends with 0 and no verdict is no pass (exceptional)', () => {
    const step = stepOf(TEXT, CLEAN_ROOM);
    expect(step).toContain('shell: bash');
    expect(step.at(-1)).toBe(`grep -qx 'clean-room: 0 shared lines' "$RUNNER_TEMP/clean-room.log"`);
  });
});
