import { join } from 'node:path';
import { expect } from '@rstest/core';
import type { CheckAgentHooks } from '../../src/check/fix-agent.ts';
import type { PolishRequest } from '../../src/polish.ts';
import type { Ports } from '../../src/ports.ts';
import { FIXTURE_TSCONFIG, makeProject, writeTree } from './project.ts';
import {
  AGENT_ARGS,
  IGNORED_OUTPUT,
  agentHooks,
  commitAll,
  expectNoCheckout,
  fixBatch,
  git,
  head,
  lateName,
  LATE_SOURCE,
  runAgent,
  scriptedHarness,
  status,
} from './fix-agent-fixtures.ts';

export const APP = 'packages/app';

export const ROOT_PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

export const MEMBER_PACKAGE = JSON.stringify({ name: 'member' });

export const packageIn = (folder: string): Record<string, string> => ({
  [`${folder}/package.json`]: ROOT_PACKAGE,
  [`${folder}/tsconfig.json`]: FIXTURE_TSCONFIG,
  [`${folder}/${lateName(1)}`]: LATE_SOURCE,
});

export interface Workspace {
  readonly files: Readonly<Record<string, string>>;
  readonly ignored?: string;
  readonly forced?: readonly string[];
  readonly untracked?: Readonly<Record<string, string>>;
  readonly from?: string;
  readonly scope?: readonly string[];
  readonly act?: (request: PolishRequest) => Promise<void>;
  readonly hooks?: CheckAgentHooks;
  readonly ports?: Ports;
}

export interface DrivenWorkspace {
  readonly root: string;
  readonly base: string;
  readonly requests: PolishRequest[];
  readonly outcome: Awaited<ReturnType<typeof runAgent>>;
}

export async function driveIn(workspace: Workspace): Promise<DrivenWorkspace> {
  const root = await makeProject({
    '.gitignore': workspace.ignored ?? IGNORED_OUTPUT,
    ...workspace.files,
  });
  commitAll(root);
  if (workspace.forced !== undefined) {
    git(root, 'add', '-f', '--', ...workspace.forced);
    git(root, 'commit', '-q', '-m', 'forced');
  }
  await writeTree(root, workspace.untracked ?? {});
  const base = head(root);
  const { harness, requests } = scriptedHarness(workspace.act ?? fixBatch);
  const outcome = await runAgent(
    join(root, workspace.from ?? ''),
    [...AGENT_ARGS, ...(workspace.scope ?? [])],
    await agentHooks(harness, workspace.hooks),
    workspace.ports,
  );
  return { root, base, requests, outcome };
}

export const stoppedLines = (driven: DrivenWorkspace): readonly string[] =>
  driven.outcome.lines.filter((line) => line.includes(' stopped: '));

export function expectUntouched(driven: DrivenWorkspace): void {
  expect([driven.requests, head(driven.root), status(driven.root)]).toStrictEqual([
    [],
    driven.base,
    '',
  ]);
  expectNoCheckout(driven.root);
}
