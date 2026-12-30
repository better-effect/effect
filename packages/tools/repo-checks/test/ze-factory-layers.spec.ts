import { afterEach, describe, expect, it } from '@rstest/core';
import {
  contractDependencyProblems,
  directorProblems,
  jobRuntimeProblems,
  domainOrderProblems,
  siblingProblems,
} from './support/ze-factory-layers.ts';
import { readPackages, sourceFilesOf } from './support/ze-factory-scan.ts';
import { ZE_FACTORY_ROOT } from './support/ze-factory-tags.ts';
import { packageText, removeWorkspaces, workspaceWith } from './support/ze-factory-workspace.ts';

afterEach(removeWorkspaces);

describe('ze-factory layers: unit tests generated from this BDD description: Given the package.json files and the director sources under ze-factory, When the domain order, the harness and adapter siblings and the director imports are checked, Then each domain package depends only on earlier domain packages, no harness or adapter depends on one of its own group, and the director depends on no adapter, harness or app and imports no node I/O module (ZFL-01, ZFL-02, ZFL-03, ZFL-04, ZFL-05), and no contracts package lists a support, domain, adapters, apps, harnesses or tools package under dependencies (ZFL-06, ZFL-07, ZFL-08)', () => {
  it('[ZFL-01] the dependencies of every domain package name only domain packages earlier in the order heavy-queue, process-rules, state, run-report, eligibility, claims, worktrees, gates, work-order, effects, sessions, team-log, jobs, director (valid)', () => {
    expect(readPackages().filter((found) => found.group === 'domain')).toHaveLength(14);
    expect(domainOrderProblems()).toStrictEqual([]);
  });

  it('[ZFL-02] no harness package depends on another harness package and no adapter on another adapter (valid)', () => {
    expect(siblingProblems()).toStrictEqual([]);
    const root = workspaceWith({
      'harnesses/claude/package.json': packageText('harness-claude', ['harness-codex']),
      'harnesses/codex/package.json': packageText('harness-codex', []),
      'adapters/git/package.json': packageText('git', ['host-node']),
      'adapters/host-node/package.json': packageText('host-node', []),
    });
    expect(siblingProblems(root)).toStrictEqual([
      'ze-factory/adapters/git: a adapters package depends on the same-group package @better-effect/zf-host-node',
      'ze-factory/harnesses/claude: a harnesses package depends on the same-group package @better-effect/zf-harness-codex',
    ]);
  });

  it('[ZFL-03] zf-director depends on no adapter, harness or app package and imports no node:fs, node:child_process or node:net (valid)', () => {
    expect(sourceFilesOf(ZE_FACTORY_ROOT, 'domain/director').length).toBeGreaterThan(10);
    expect(directorProblems()).toStrictEqual([]);
    const root = workspaceWith({
      'domain/director/package.json': packageText('director', ['git', 'harness-claude', 'cli']),
      'domain/director/src/a.ts':
        "import { readFileSync } from 'node:fs';\nimport net from 'net';\nconst later = import('node:child_process');\n",
      'adapters/git/package.json': packageText('git', []),
      'harnesses/claude/package.json': packageText('harness-claude', []),
      'apps/cli/package.json': packageText('cli', []),
    });
    expect(directorProblems(root)).toStrictEqual([
      'ze-factory/domain/director: depends on @better-effect/zf-git, a adapters package',
      'ze-factory/domain/director: depends on @better-effect/zf-harness-claude, a harnesses package',
      'ze-factory/domain/director: depends on @better-effect/zf-cli, a apps package',
      'ze-factory/domain/director/src/a.ts: imports node:fs',
      'ze-factory/domain/director/src/a.ts: imports net',
      'ze-factory/domain/director/src/a.ts: imports node:child_process',
    ]);
  });

  it('[ZFL-09] [regression] no job package depends on zf-jobs at run time and the runtime of the jobs names none of them, and a synthetic workspace that does both is reported (valid, invalid)', () => {
    expect(readPackages().filter((found) => found.group === 'jobs').length).toBeGreaterThan(0);
    expect(jobRuntimeProblems()).toStrictEqual([]);
    const root = workspaceWith({
      'jobs/broom/package.json': packageText('job-broom', ['jobs']),
      'domain/jobs/package.json': packageText('jobs', []),
      'domain/jobs/src/a.ts': "export const first = 'broom';\n",
      'domain/jobs/src/testkit/b.ts': "export const second = 'broom';\n",
    });
    expect(jobRuntimeProblems(root)).toStrictEqual([
      'ze-factory/jobs/broom: depends on @better-effect/zf-jobs at run time',
      'ze-factory/domain/jobs/src/a.ts: names the job broom',
    ]);
  });

  it('[ZFL-04] a domain package that depends on a later domain package, here zf-claims on zf-jobs, is reported (invalid)', () => {
    const root = workspaceWith({
      'domain/claims/package.json': packageText('claims', ['jobs']),
      'domain/jobs/package.json': packageText('jobs', ['claims']),
    });
    expect(domainOrderProblems(root)).toStrictEqual([
      'ze-factory/domain/claims: depends on zf-jobs, which is not earlier in the domain order',
    ]);
  });

  it('[ZFL-05] a domain package without a dependencies field, one outside the order, and a missing director are reported, not skipped (exceptional)', () => {
    const root = workspaceWith({
      'domain/state/package.json': packageText('state'),
      'domain/extra/package.json': packageText('extra', []),
    });
    expect(domainOrderProblems(root)).toStrictEqual([
      'ze-factory/domain/extra: the package is not in the domain order',
      'ze-factory/domain/state: package.json has no dependencies field',
    ]);
    expect(directorProblems(root)).toStrictEqual([
      'ze-factory/domain/director: the package is missing',
    ]);
  });

  it('[ZFL-06] no contracts package lists a support, domain, adapters, apps, harnesses or tools package under dependencies (valid)', () => {
    expect(readPackages().filter((found) => found.group === 'contracts')).toHaveLength(5);
    expect(contractDependencyProblems()).toStrictEqual([]);
  });

  it('[ZFL-07] a contracts package that depends on zf-testkit, zf-claims, zf-git, zf-cli, zf-harness-claude or tools-pick at run time is reported (invalid)', () => {
    const root = workspaceWith({
      'contracts/ports/package.json': JSON.stringify({
        name: '@better-effect/zf-ports',
        dependencies: {
          '@better-effect/zf-model': 'workspace:*',
          '@better-effect/zf-testkit': 'workspace:*',
          '@better-effect/zf-claims': 'workspace:*',
          '@better-effect/zf-git': 'workspace:*',
          '@better-effect/zf-cli': 'workspace:*',
          '@better-effect/zf-harness-claude': 'workspace:*',
          '@better-effect/tools-pick': 'workspace:*',
        },
      }),
      'contracts/model/package.json': packageText('model', []),
      'support/testkit/package.json': packageText('testkit', []),
      'domain/claims/package.json': packageText('claims', []),
      'adapters/git/package.json': packageText('git', []),
      'apps/cli/package.json': packageText('cli', []),
      'harnesses/claude/package.json': packageText('harness-claude', []),
    });
    expect(contractDependencyProblems(root)).toStrictEqual([
      'ze-factory/contracts/ports: depends on @better-effect/zf-testkit, a support package, at run time',
      'ze-factory/contracts/ports: depends on @better-effect/zf-claims, a domain package, at run time',
      'ze-factory/contracts/ports: depends on @better-effect/zf-git, a adapters package, at run time',
      'ze-factory/contracts/ports: depends on @better-effect/zf-cli, a apps package, at run time',
      'ze-factory/contracts/ports: depends on @better-effect/zf-harness-claude, a harnesses package, at run time',
      'ze-factory/contracts/ports: depends on @better-effect/tools-pick, a tools package, at run time',
    ]);
  });

  it('[ZFL-08] a development dependency on zf-testkit and a contracts package without a dependencies field are not reported (exceptional)', () => {
    const root = workspaceWith({
      'contracts/ports/package.json': JSON.stringify({
        name: '@better-effect/zf-ports',
        dependencies: { '@better-effect/zf-model': 'workspace:*' },
        devDependencies: { '@better-effect/zf-testkit': 'workspace:*' },
      }),
      'contracts/model/package.json': packageText('model'),
      'support/testkit/package.json': packageText('testkit', []),
    });
    expect(contractDependencyProblems(root)).toStrictEqual([]);
  });
});
