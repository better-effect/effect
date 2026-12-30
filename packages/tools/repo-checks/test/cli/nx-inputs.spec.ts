import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { readNxJson } from 'nx/src/config/nx-json';
import type { NxJsonConfiguration } from 'nx/src/config/nx-json';
import type { ProjectGraph } from 'nx/src/config/project-graph';
import type { TargetConfiguration } from 'nx/src/config/workspace-json-project-json';
import { createTaskHasher } from 'nx/src/hasher/create-task-hasher';
import { createProjectGraphAsync } from 'nx/src/project-graph/project-graph';
import { createTaskGraph } from 'nx/src/tasks-runner/create-task-graph';

const WORKSPACE_ROOT = new URL('../../../../..', import.meta.url).pathname;
const PROJECT = 'cli';
const TARGET = 'test';
const TASK_ID = `${PROJECT}:${TARGET}`;
const SETUP_TIMEOUT_MS = 120_000;

type Env = NodeJS.ProcessEnv;

interface Workspace {
  readonly graph: ProjectGraph;
  readonly nxJson: NxJsonConfiguration;
}

async function loadWorkspace(): Promise<Workspace> {
  const graph = await createProjectGraphAsync({ exitOnError: true });
  return { graph, nxJson: readNxJson(WORKSPACE_ROOT) };
}

async function hashOf(workspace: Workspace, graph: ProjectGraph, env: Env): Promise<string> {
  const taskGraph = createTaskGraph(graph, {}, [PROJECT], [TARGET], undefined, {}, true);
  const task = taskGraph.tasks[TASK_ID];
  if (task === undefined) assert.fail(`no ${TASK_ID} task in the task graph`);
  const hasher = createTaskHasher(graph, workspace.nxJson, {});
  const hash = await hasher.hashTask(task, taskGraph, env);
  return hash.value;
}

function targetOf(graph: ProjectGraph): TargetConfiguration {
  const target = graph.nodes[PROJECT]?.data.targets?.[TARGET];
  if (target === undefined) assert.fail(`no ${TASK_ID} target in the project graph`);
  return target;
}

function commandOptionsOf(value: unknown): { readonly command: unknown; readonly cwd: unknown } {
  const known = typeof value === 'object' && value !== null;
  return {
    command: known ? Reflect.get(value, 'command') : undefined,
    cwd: known ? Reflect.get(value, 'cwd') : undefined,
  };
}

function withoutEnvInputs(graph: ProjectGraph): ProjectGraph {
  const copy = structuredClone(graph);
  const target = targetOf(copy);
  target.inputs = (target.inputs ?? []).filter((input) => typeof input === 'string');
  return copy;
}

describe('[nx-inputs] the cli test target hash follows the color variables', () => {
  let workspace: Workspace;
  let savedDaemon: string | undefined;

  beforeAll(async () => {
    savedDaemon = process.env['NX_DAEMON'];
    process.env['NX_DAEMON'] = 'false';
    workspace = await loadWorkspace();
  }, SETUP_TIMEOUT_MS);

  afterAll(() => {
    if (savedDaemon === undefined) delete process.env['NX_DAEMON'];
    else process.env['NX_DAEMON'] = savedDaemon;
  });

  it('[nx-inputs] [regression] cli:test lists FORCE_COLOR and NO_COLOR as environment inputs', () => {
    const inputs = targetOf(workspace.graph).inputs ?? [];
    expect(inputs).toContainEqual({ env: 'FORCE_COLOR' });
    expect(inputs).toContainEqual({ env: 'NO_COLOR' });
  });

  it('[nx-inputs] [regression] cli:test keeps its command and its working folder', () => {
    const options = commandOptionsOf(targetOf(workspace.graph).options);
    expect(options.command).toBe('rstest run');
    expect(options.cwd).toBe('packages/cli');
  });

  it('[nx-inputs] [regression] the same environment gives the same cli:test hash', async () => {
    const first = await hashOf(workspace, workspace.graph, { FORCE_COLOR: '1' });
    const second = await hashOf(workspace, workspace.graph, { FORCE_COLOR: '1' });
    expect(second).toBe(first);
  });

  it('[nx-inputs] [regression] setting FORCE_COLOR changes the cli:test hash', async () => {
    const plain = await hashOf(workspace, workspace.graph, {});
    const forced = await hashOf(workspace, workspace.graph, { FORCE_COLOR: '1' });
    expect(forced).not.toBe(plain);
  });

  it('[nx-inputs] [regression] setting NO_COLOR changes the cli:test hash', async () => {
    const plain = await hashOf(workspace, workspace.graph, {});
    const muted = await hashOf(workspace, workspace.graph, { NO_COLOR: '1' });
    expect(muted).not.toBe(plain);
  });

  it('[nx-inputs] [regression] another value of one variable changes the cli:test hash', async () => {
    const forcedOn = await hashOf(workspace, workspace.graph, { FORCE_COLOR: '1' });
    const forcedOff = await hashOf(workspace, workspace.graph, { FORCE_COLOR: '0' });
    const mutedOn = await hashOf(workspace, workspace.graph, { NO_COLOR: '1' });
    const mutedOther = await hashOf(workspace, workspace.graph, { NO_COLOR: '2' });
    expect(forcedOff).not.toBe(forcedOn);
    expect(mutedOther).not.toBe(mutedOn);
  });

  it('[nx-inputs] [regression] each variable gives its own hash, and both together give a third', async () => {
    const forced = await hashOf(workspace, workspace.graph, { FORCE_COLOR: '1' });
    const muted = await hashOf(workspace, workspace.graph, { NO_COLOR: '1' });
    const both = await hashOf(workspace, workspace.graph, { FORCE_COLOR: '1', NO_COLOR: '1' });
    expect(new Set([forced, muted, both]).size).toBe(3);
  });

  it('[nx-inputs] [regression] a variable that is not an input leaves the cli:test hash alone', async () => {
    const plain = await hashOf(workspace, workspace.graph, {});
    const other = await hashOf(workspace, workspace.graph, { UNRELATED_VARIABLE: 'x' });
    expect(other).toBe(plain);
  });

  it('[nx-inputs] [regression] without the environment inputs the color variables leave the hash alone', async () => {
    const bare = withoutEnvInputs(workspace.graph);
    const plain = await hashOf(workspace, bare, {});
    const forced = await hashOf(workspace, bare, { FORCE_COLOR: '1' });
    const muted = await hashOf(workspace, bare, { NO_COLOR: '1' });
    expect(forced).toBe(plain);
    expect(muted).toBe(plain);
  });
});
