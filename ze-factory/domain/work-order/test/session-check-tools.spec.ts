import { describe, expect, it } from '@rstest/core';
import {
  changedLintSteps,
  rebasedOxlintConfig,
  stepsOfLines,
  targetLinesOf,
} from '../src/session-check-tools.ts';

const MAIN = '/main';

describe('tools of a session check: unit tests generated from this BDD description: Given the project graph and the lint config of the main clone, When a check is planned, Then the lines of a target are read from the graph (SCT-01), a line becomes a step only when its program is one that the main clone gives (SCT-02), the lint config reaches the same files from another folder and loads its plugins from the main clone (SCT-03), a config of another shape gives nothing (SCT-04), and the step of changed-lint keeps its words and names the pinned git folder (SCT-05)', () => {
  it('[SCT-01] one command, a list of commands, no target, no project and no graph are told apart (valid, invalid, exceptional)', () => {
    const graph = JSON.stringify({
      nodes: {
        a: { data: { targets: { lint: { options: { commands: ['x', 'y'] } } } } },
        b: { data: { targets: { lint: { options: { command: 'z' } } } } },
        c: {},
      },
    });
    expect(targetLinesOf(graph, 'a', 'lint')).toStrictEqual(['x', 'y']);
    expect(targetLinesOf(graph, 'b', 'lint')).toStrictEqual(['z']);
    expect(targetLinesOf(graph, 'c', 'lint')).toStrictEqual([]);
    for (const [text, project] of [
      [graph, 'nope'],
      [graph, 'constructor'],
      ['no json', 'a'],
      [undefined, 'a'],
    ] as const) {
      expect(targetLinesOf(text, project, 'lint')).toBeUndefined();
    }
  });

  it('[SCT-02] the words after the program stay, and another program, another script or no line gives no step at all (valid, invalid)', () => {
    const [step] = stepsOfLines(MAIN, ['eslint --max-warnings 0 a']) ?? [];
    expect(step?.args.slice(-3)).toStrictEqual(['--max-warnings', '0', 'a']);
    for (const lines of [[], ['astro check'], ['node ./x.js'], ['oxlint a', 'rm -rf a']]) {
      expect(stepsOfLines(MAIN, lines)).toBeUndefined();
    }
  });

  it('[SCT-03] relative plugins become paths of the main clone and globs match below any folder (valid)', () => {
    const text = rebasedOxlintConfig(
      JSON.stringify({
        jsPlugins: ['./tools/p.ts', { name: 'n', specifier: '@s/p' }],
        ignorePatterns: ['**/dist/**', 'ai-plans/**'],
        overrides: [{ files: ['a/**', '**/test/**'], excludeFiles: ['b/**'], rules: { r: 'off' } }],
        rules: { r: 'error' },
      }),
      MAIN,
    );
    expect(JSON.parse(text ?? '')).toStrictEqual({
      jsPlugins: ['/main/tools/p.ts', { name: 'n', specifier: '@s/p' }],
      ignorePatterns: ['**/dist/**', '**/ai-plans/**'],
      overrides: [
        { files: ['**/a/**', '**/test/**'], excludeFiles: ['**/b/**'], rules: { r: 'off' } },
      ],
      rules: { r: 'error' },
    });
  });

  it('[SCT-04] no text, no JSON, no object and a config with no plugin list or no overrides give nothing (exceptional)', () => {
    for (const text of [undefined, '{', '[]', '{"overrides":[]}', '{"jsPlugins":[]}']) {
      expect(rebasedOxlintConfig(text, MAIN)).toBeUndefined();
    }
  });

  it('[SCT-05] changed-lint keeps the words of its line around the script and gets the git folder of the director, and a line of another shape gives no step (valid, invalid)', () => {
    const folder = '/main/.git/worktrees/x';
    const [step] = changedLintSteps(MAIN, folder, ['node --a=b c/d.ts --base x']) ?? [];
    expect(step?.args).toStrictEqual([
      '--a=b',
      '/main/c/d.ts',
      '--guest-git-dir',
      folder,
      '--base',
      'x',
    ]);
    for (const lines of [[], ['nx run a:b'], ['node --only'], ['node a.ts', 'node b.ts']]) {
      expect(changedLintSteps(MAIN, folder, lines)).toBeUndefined();
    }
  });
});
