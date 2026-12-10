import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPOSITORY = path.resolve(import.meta.dirname, '../../..');
const AGENTS = 'AGENTS.md';
const PROCESS = 'docs/process.md';
const WORKFLOW = '.github/workflows/ci.yml';
const RUNBOOKS = 'docs/agent-guide/runbooks';
const RED = `${RUNBOOKS}/red.md`;
const RED_REVIEW = `${RUNBOOKS}/red-review.md`;
const CODE_REVIEW = `${RUNBOOKS}/code-review.md`;
const RENAME_TRAILER = 'Rename-only: <old> -> <new>';
const CROSS_REPOSITORY_TEXT = [
  'repo:*',
  'Cross-repo',
  'cross-repo',
  'repo:website',
  'repo:benchmarks',
  'better-effect/website',
  'better-effect/benchmarks',
];
const LINT_EXCEPTION = [
  'A code exception to a lint rule is an inline disable',
  'never a config-level rule off',
  '(DL-368)',
];
const REPOSITORY_GATES = ['format-check', 'boundaries', 'clean-room', 'changed-lint', 'pr-size'];
const STUB_CALL = 'return notImplemented();';
const KERNEL_IMPORT = "import { notImplemented } from '@better-effect/kernel'";
const VERIFIED_LINE = 'VERIFIED sha=<main sha> files=<n> command="<cmd>" findings=0';

const textOf = (file: string): string => readFileSync(path.join(REPOSITORY, file), 'utf8');

const linesOf = (file: string): readonly string[] => textOf(file).split('\n');

function lineStarting(file: string, start: string): string {
  const line = linesOf(file).find((candidate) => candidate.startsWith(start));
  assert(line !== undefined, `${file} has no line that starts with ${start}`);
  return line;
}

function expectStates(file: string, start: string, ...parts: readonly (string | number)[]): void {
  const line = lineStarting(file, start);
  const wanted = parts.map((part) =>
    typeof part === 'number' ? `/issues/${String(part)})` : part,
  );
  expect(wanted.filter((part) => !line.includes(part))).toStrictEqual([]);
}

function blockStates(file: string, start: string, ...parts: readonly (string | number)[]): void {
  const lines = linesOf(file);
  const from = lines.findIndex((candidate) => candidate.startsWith(start));
  assert(from >= 0, `${file} has no line that starts with ${start}`);
  const after = lines.findIndex(
    (candidate, index) => index > from && (candidate.startsWith('**') || candidate.startsWith('#')),
  );
  const block = lines.slice(from, after === -1 ? undefined : after).join('\n');
  const wanted = parts.map((part) =>
    typeof part === 'number' ? `/issues/${String(part)})` : part,
  );
  expect(wanted.filter((part) => !block.includes(part))).toStrictEqual([]);
}

function absent(file: string, ...parts: readonly string[]): void {
  const text = textOf(file);
  expect(parts.filter((part) => text.includes(part))).toStrictEqual([]);
}

function gatesSection(): readonly string[] {
  const lines = linesOf(PROCESS);
  const from = lines.indexOf('## Gates');
  const to = lines.findIndex((line, index) => index > from && line.startsWith('## '));
  return lines.slice(from + 1, to);
}

const bare = (line: string): string =>
  line
    .replace(/\s+#\s.*$/, '')
    .replace(/\s--output-style=\S+/, '')
    .trim();

const workflowCommands = (): readonly string[] =>
  linesOf(WORKFLOW)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('run: '))
    .map((line) => line.slice('run: '.length));

const AFFECTED_FORM = /^pnpm nx affected -t (\S+)(?: --exclude=\S+)? (--base=\S+)$/;

const PROJECT_TARGET = /pnpm nx run [\w-]+:(test|e2e) --output-style=static/g;

const workflowAffected = (): {
  readonly targets: readonly string[];
  readonly bases: readonly string[];
} => {
  const forms = workflowCommands()
    .map((line) => AFFECTED_FORM.exec(bare(line)))
    .filter((form) => form !== null);
  const alone = [...textOf(WORKFLOW).matchAll(PROJECT_TARGET)].map(([, target = '']) => target);
  return {
    targets: [...new Set([...forms.flatMap((form) => form[1]?.split(',') ?? []), ...alone])],
    bases: [...new Set(forms.map((form) => form[2] ?? ''))],
  };
};

const targetsOf = (command: string): readonly string[] =>
  / -t (\S+)/.exec(command)?.[1]?.split(',') ?? [];

const gateTargets = (commands: readonly string[], target: string): readonly string[] =>
  commands.map(targetsOf).find((targets) => targets.includes(target)) ?? [];

const localCommands = (): readonly string[] =>
  gatesSection().filter((line) => line.startsWith('pnpm nx '));

describe('process documents state the queued decisions', () => {
  it('[PD-01] the local affected command is the one of the pull request workflow', () => {
    const local = localCommands().find((line) => line.startsWith('pnpm nx affected -t'));
    const localForm = AFFECTED_FORM.exec(bare(local ?? ''));
    const workflow = workflowAffected();

    expect(local).toBeDefined();
    expect(workflow.targets.toSorted()).toStrictEqual(localForm?.[1]?.split(',').toSorted());
    expect(workflow.bases).toStrictEqual([localForm?.[2]]);
    expect(
      localCommands().filter((line) => line.startsWith('pnpm nx run-many -t typecheck')),
    ).toStrictEqual([]);
  });

  it('[PD-02] the local repository gates are the five of DL-314 and the workflow runs each', () => {
    const local = gateTargets(localCommands(), 'changed-lint');
    const workflow = gateTargets(workflowCommands(), 'changed-lint');

    expect(local).toStrictEqual(REPOSITORY_GATES);
    expect(REPOSITORY_GATES.filter((gate) => !workflow.includes(gate))).toStrictEqual([]);
  });

  it('[PD-03] the rule before every push names the affected projects and DL-314', () => {
    expectStates(AGENTS, '- **Before every push:**', 'affected projects', 2057);
  });

  it('[PD-04] one bullet bans as assertions and keeps as const and satisfies', () => {
    expectStates(
      AGENTS,
      '- **No `as` type assertions',
      '`as const`',
      '`satisfies`',
      2009,
      'tests',
      2017,
    );
  });

  it('[PD-05] the clean-room bullet gives the DL-287 allow reason', () => {
    expectStates(AGENTS, '- **Clean room', 'generic TS idiom; DL-287; #<issue>', 1737);
  });

  it('[PD-06] the three RED scope texts say a stub calls the kernel notImplemented', () => {
    expectStates(AGENTS, '- **RED scope', STUB_CALL, 1698, KERNEL_IMPORT);
    expectStates(PROCESS, '**RED scope', STUB_CALL, 1698, KERNEL_IMPORT);
    expectStates(RED, '3. **Failing spec**', STUB_CALL, KERNEL_IMPORT);
    absent(AGENTS, 'does not import the kernel yet');
    absent(PROCESS, 'does not import the kernel yet', 'tools/scripts/not-implemented.d.ts');
    absent(RED, 'ambient');
  });

  it('[PD-07] the GREEN scope bullet lets the file list grow by a conversion file', () => {
    expectStates(AGENTS, '- **GREEN scope', 1698, 1738, 'row I41');
  });

  it('[PD-08] a paragraph states the one-line additions of DL-288', () => {
    expectStates(
      PROCESS,
      '**One-line additions',
      'RED or GREEN',
      1738,
      'without a new plan round',
      'names the line and the convention',
      'reviewer checks it',
      'still needs the planner',
    );
  });

  it('[PD-09] the issue table has the rows I41 and I42', () => {
    expectStates(PROCESS, '| I41 ', 'PLAN GAP (DL-276): <files>', 1698);
    expectStates(
      PROCESS,
      '| I42 ',
      'PLAN FILES ADDED (DL-276): <files>',
      'No plan-review round',
      '2000 added lines',
      'merges first',
    );
  });

  it('[PD-10] a verify-only or delivered issue closes without a pull request', () => {
    expectStates(AGENTS, '- One issue is one concern', 'verify-only', 1700, 2104);
    expectStates(PROCESS, '| I43 ', VERIFIED_LINE, 'delivered-by=#<PR>', 2104);
    expectStates(
      PROCESS,
      '| I44 ',
      'VERDICT: APPROVED',
      'another vendor',
      'The supervisor pass closes the issue',
    );
    expectStates(`${RUNBOOKS}/planning.md`, '   - **Verify-only', 'row I43');
    expectStates(`${RUNBOOKS}/plan-review.md`, '- **Verify-only', 'row I44');
  });

  it('[PD-11] GREEN carries RED commits and a fresh RED reviewer writes the new RED-SHA', () => {
    expectStates(
      PROCESS,
      '**GREEN carries RED commits',
      'RED-SHA',
      1729,
      'fresh RED reviewer from another vendor',
      'frozen paths',
      'before code review',
    );
    expectStates(PROCESS, '| I45 ', 'RED CARRIED sha=<sha>');
    expectStates(
      `${RUNBOOKS}/red-review.md`,
      '   - **Carried RED',
      'RED CARRIED',
      'frozen paths',
      'P02',
    );
  });

  it('[PD-12] a pause on new work stops only claims on issues without an open pull request', () => {
    expectStates(
      PROCESS,
      '**A pause on new work',
      'open PR',
      'P0 issues the owner names',
      'Filing',
      1735,
    );
  });

  it('[PD-13] every naming decision gets its vocabulary row issue in the same pass', () => {
    expectStates(
      `${RUNBOOKS}/owner-desk.md`,
      '5. **Enforcement**',
      'tools/scripts/vocabulary.json',
      'in the same pass',
      2024,
    );
  });

  it('[PD-14] Effect code held as test input strings is data under the wildcard rule', () => {
    expectStates(AGENTS, '- **No wildcard module syntax', 'test input strings', 2107);
  });

  it('[PD-15] a cleanup repair is one commit with the same spec names and passing count', () => {
    expectStates(
      PROCESS,
      '**Cleanup repair',
      'one commit',
      'no new test',
      'what the cleanup removes',
      'same spec names',
      'passing count',
      'bug in a frozen path still needs a failing commit',
      2108,
    );
    expectStates(RED, '8. **Test repair', 'cleanup repair', 'one commit', 'PR body');
  });

  it('[PD-16] a tool that moves into packages/tools has its own issue update the frozen specs in RED', () => {
    expectStates(
      PROCESS,
      '**Tool move',
      'packages/tools/<tool>',
      'RED commit',
      'compatibility wrapper',
      2167,
    );
  });

  it('[PD-17] while slots are limited every slot goes to getting open pull requests merged', () => {
    expectStates(
      PROCESS,
      'While slots are limited',
      'provisioner assigns every slot',
      'without an open PR',
      2175,
    );
  });

  it('[PD-18] no process text names another repository, and the website and benchmark rules stay in AGENTS.md', () => {
    expectStates(
      AGENTS,
      '- **Website and benchmarks',
      'apps/website',
      'apps/benchmark',
      'packages/benchmark/*',
      2224,
      2229,
    );
    expectStates(
      AGENTS,
      '- **Website and benchmark content',
      'DL-175',
      'Example from effect.website (MIT), © Effect contributors',
      'operator name',
    );
    for (const file of [
      AGENTS,
      PROCESS,
      CODE_REVIEW,
      `${RUNBOOKS}/supervisor.md`,
      'docs/agent-guide/start-here.md',
    ]) {
      absent(file, ...CROSS_REPOSITORY_TEXT);
    }
    absent(PROCESS, '## Cross-repo work');
  });

  it('[PD-19] the code review step on standards asks a recipe to use the standard API', () => {
    expectStates(
      CODE_REVIEW,
      '4. **Standards.**',
      'A recipe uses the JS or platform standard API and does not rebuild what it provides.',
      'A limit of the standard is written on the recipe page.',
    );
  });

  it('[PD-20] a pure rename is one commit with Rename-only trailers and has no GREEN step', () => {
    blockStates(PROCESS, '**Rename repair', RENAME_TRAILER, 'one commit', 2263);
    expectStates(AGENTS, '- **Rename repair (DL-359)', RENAME_TRAILER, 'docs/process.md');
    expectStates(
      `${RUNBOOKS}/planning.md`,
      '   - A change that only renames',
      'rename repair (DL-359)',
      'no RED/GREEN split',
    );
    expectStates(`${RUNBOOKS}/red-review.md`, '   - For a rename repair', 'trailer per name');
    expectStates(
      `${RUNBOOKS}/green.md`,
      'A rename repair (DL-359) has no GREEN step',
      'Do not claim it at GREEN',
    );
  });

  it('[PD-21] RED commits the regenerated API report and a changeset, and a hand edit is critical', () => {
    for (const file of [AGENTS, PROCESS]) {
      expectStates(
        file,
        file === AGENTS ? '- **RED scope' : '**RED scope',
        'api-report-write',
        'a changeset',
        '(DL-367)',
      );
    }
    expectStates(
      `${RUNBOOKS}/red-review.md`,
      '   - When RED changed a public declaration',
      'api-report-write',
      'critical finding',
      '(DL-367)',
    );
  });

  it('[PD-22] a code exception to a lint rule is an inline disable and never a config-level rule off', () => {
    expectStates(AGENTS, '- **No comments in code', ...LINT_EXCEPTION);
    expectStates(CODE_REVIEW, '4. **Standards.**', ...LINT_EXCEPTION);
  });

  it('[PD-23] the RED scope texts of AGENTS.md and docs/process.md say generated files never count as out of RED scope and name red-scope', () => {
    expectStates(
      AGENTS,
      '- **RED scope',
      'red-scope',
      'linguist-generated=true',
      '.gitattributes',
      'never counts as out of RED scope',
      2475,
    );
    expectStates(
      PROCESS,
      '**RED scope',
      'red-scope',
      'linguist-generated=true',
      '.gitattributes',
      'never counts as out of RED scope',
      2475,
    );
  });

  it('[PD-24] the Gates table, the preflight and the RED runbooks list red-scope', () => {
    const gates = gatesSection();
    expect(gates.find((line) => line.startsWith('| Pull request'))).toContain('`red-scope`');
    expect(
      gates.find((line) =>
        line.startsWith(
          'node --conditions=@better-effect/source tools/scripts/check-red-scope.ts <RED sha>',
        ),
      ),
    ).toBeDefined();
    expectStates(`${RUNBOOKS}/red-review.md`, '4. **Form**', 'check-red-scope.ts');
    expectStates(RED, '4. Prove RED:', 'check-red-scope.ts');
  });

  it('[PD-25] a proven rename-only commit is not counted against the size limit', () => {
    expectStates(AGENTS, '- One issue is one concern', 'Rename-only', 'pr-size', 2426);
    blockStates(PROCESS, '**Rename repair', 'pr-size', 'not counted', 2426);
    expectStates(PROCESS, '| I07 ', 'Rename-only', 'pr-size');
    expectStates(PROCESS, '| P09 ', 'Rename-only', 'pr-size');
  });

  it('[PD-26] no document or runbook tells a worker to skip the Nx cache, and the shared cache is set up', () => {
    const files = [AGENTS, PROCESS, RED, CODE_REVIEW];
    const offending = files.flatMap((file) =>
      linesOf(file).filter(
        (line) => line.includes('--skip-nx-cache') && !line.includes('Never add'),
      ),
    );

    expect(offending).toStrictEqual([]);
    expect(textOf(PROCESS)).toContain('NX_CACHE_DIRECTORY');
    expect(textOf('.claude/settings.json')).toContain('NX_CACHE_DIRECTORY');
  });

  it('[PD-27] every worktree is inside the main clone and a second copy of the repository is forbidden', () => {
    const agents = textOf(AGENTS);

    expect(agents).toContain('git worktree add .claude/worktrees/<name> <branch>');
    expect(agents).toContain('Never make a second clone, a copy of the repository');
    expect(agents).toContain('outside the main clone');
  });

  it('[PD-28] verdicts use comments and skip formal reviews', () => {
    expectStates(PROCESS, '- Verdicts are comments only', '"Request changes"', 2586);
    expectStates(AGENTS, '- A verdict is one comment', 'Never a formal GitHub', 2586);
    expectStates(
      RED_REVIEW,
      'One verdict comment on the PR',
      'Never a formal GitHub review',
      'DL-400',
    );
    expectStates(CODE_REVIEW, '6. ', 'DL-400', 'never as "Approve" or "Request changes"');
  });

  it('[PD-29] an older request changes review is dismissed before merge checks', () => {
    blockStates(
      PROCESS,
      '- **An old "Request changes" review**',
      'older commit',
      'head commit is never dismissed',
      '/dismissals',
      'superseded by VERDICT: APPROVED ROUND <n> at <sha>',
    );
    expectStates(CODE_REVIEW, '- `APPROVED`: first dismiss', 'older commit', '--auto');
    absent(CODE_REVIEW, '--squash --auto');
  });

  it('[PD-30] a standing request changes review blocks merge readiness', () => {
    expectStates(PROCESS, '  5. no unanswered', 'reviewDecision', 'CHANGES_REQUESTED');
    expectStates(PROCESS, '| I34 ', '"Request changes" review');
    expectStates(PROCESS, '| I35 ', 'standing "Request changes" review');
  });
});
