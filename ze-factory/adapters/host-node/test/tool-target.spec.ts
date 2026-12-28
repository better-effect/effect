import { describe, expect, it } from '@rstest/core';
import { targetPlanOf } from '../src/tool-target.ts';
import type { TargetTexts } from '../src/tool-target.ts';

const TREE = '/tree';
const ROOT = 'packages/one';
const RUN = 'nx:run-commands';

interface Shape {
  readonly target?: string;
  readonly options: Readonly<Record<string, unknown>>;
  readonly listed?: Readonly<Record<string, unknown>>;
  readonly shared?: Readonly<Record<string, unknown>>;
  readonly dependsOn?: unknown;
  readonly executor?: string;
}

function textsOf(shape: Shape): TargetTexts {
  const { target = 'lint', options, listed, shared, dependsOn, executor = RUN } = shape;
  const own = { options, ...(dependsOn === undefined ? {} : { dependsOn }) };
  return {
    graph: JSON.stringify({
      nodes: {
        one: {
          data: {
            root: ROOT,
            targets: { [target]: { executor, options: listed ?? { ...shared, ...options } } },
          },
        },
      },
    }),
    nx: JSON.stringify({ targetDefaults: { [target]: { options: shared ?? {} } } }),
    projectOf: (root) =>
      root === ROOT ? JSON.stringify({ targets: { [target]: own } }) : undefined,
  };
}

const planOf = (shape: Shape) =>
  targetPlanOf({ tree: TREE, project: 'one', target: shape.target ?? 'lint' }, textsOf(shape));

describe('the plan of a direct target: unit tests generated from this BDD description: Given the Nx graph, nx.json and project.json of a tree, When one target of one project is asked for, Then plain commands of known programs become starts of node with the folder and the variables of the target (TLS-01, TLS-02), a typecheck that depends only on the typecheck of its references is direct when tsc builds them itself (TLS-03), and each other shape has no plan: another executor, a shell word, an unknown program, commands side by side, an unknown option, another dependency, a target that is not in the list (TLS-04), a graph that is older than the files, and texts that are missing or broken (TLS-05)', () => {
  it('[TLS-01] two commands one after the other are two starts of node (valid)', () => {
    const plan = planOf({
      options: { commands: ['oxlint {projectRoot}', 'eslint {projectRoot}'], parallel: false },
      shared: { env: { NODE_OPTIONS: '--conditions=x' } },
    });
    expect(plan).toStrictEqual({
      cwd: TREE,
      env: { NODE_OPTIONS: '--conditions=x' },
      commands: [
        { line: `oxlint ${ROOT}`, args: [`${TREE}/node_modules/oxlint/bin/oxlint`, ROOT] },
        { line: `eslint ${ROOT}`, args: [`${TREE}/node_modules/eslint/bin/eslint.js`, ROOT] },
      ],
    });
  });

  it('[TLS-02] the folder of the target is the folder of the start (valid)', () => {
    const plan = planOf({
      target: 'test',
      options: { command: 'rstest run', cwd: '{projectRoot}' },
    });
    expect(plan?.cwd).toBe(`${TREE}/${ROOT}`);
    expect(plan?.commands.map(({ args }) => args)).toStrictEqual([
      [`${TREE}/node_modules/@rstest/core/bin/rstest.js`, 'run'],
    ]);
  });

  it('[TLS-03] a typecheck is direct only when its command builds the references itself (valid, invalid)', () => {
    const typecheck = (command: string) =>
      planOf({ target: 'typecheck', options: { command }, dependsOn: ['^typecheck'] });
    expect(typecheck('node bin/tsc --build {projectRoot}')?.commands[0]?.args).toStrictEqual([
      'bin/tsc',
      '--build',
      ROOT,
    ]);
    expect(typecheck('node bin/tsc -p {projectRoot}')).toBeUndefined();
  });

  it('[TLS-04] each other shape has no plan (invalid)', () => {
    const shapes: readonly Shape[] = [
      { options: { command: 'eslint .' }, executor: 'nx:noop' },
      { options: { command: 'eslint . && rm x' } },
      { options: { command: 'eslint $HOME' } },
      { options: { command: 'pnpm lint' } },
      { options: { command: 'toString' } },
      { options: { command: 'node' } },
      { options: { commands: ['eslint a', 'eslint b'] } },
      { options: { commands: [] } },
      { options: { command: 'eslint .', commands: ['eslint .'] } },
      { options: { command: 'eslint .', args: '--fix' } },
      { options: { command: 'eslint .', env: { A: 1 } } },
      { options: { command: 'eslint .', cwd: 3 } },
      { options: { command: 'eslint .' }, dependsOn: ['build'] },
      { options: { command: 'eslint .' }, dependsOn: 'build' },
      { target: 'build', options: { command: 'eslint .' } },
    ];
    expect(shapes.map((shape) => planOf(shape))).toStrictEqual(shapes.map(() => undefined));
  });

  it('[TLS-05] a graph that does not hold the options of the files, and a missing or broken text, give no plan (exceptional)', () => {
    const options = { command: 'eslint .' };
    const good = textsOf({ options });
    const ask = { tree: TREE, project: 'one', target: 'lint' };
    expect(targetPlanOf(ask, good)).toBeDefined();
    expect(planOf({ options, listed: { command: 'eslint --old' } })).toBeUndefined();
    expect(targetPlanOf(ask, { ...good, graph: undefined })).toBeUndefined();
    expect(targetPlanOf(ask, { ...good, graph: '{' })).toBeUndefined();
    expect(targetPlanOf(ask, { ...good, projectOf: () => undefined })).toBeUndefined();
    expect(targetPlanOf({ ...ask, project: 'two' }, good)).toBeUndefined();
  });
});
