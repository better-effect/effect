import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { repoLint } from '@better-effect/tools-lint-config';
import { afterEach, describe, expect, it } from '@rstest/core';
import { LINT_CONFIG } from '../../../../../tools/config/lint/index.ts';
import { rulesFromBlocks } from '../../../../lint/test/support/effective-rules.ts';

const MCWA = '@better-effect/core-mcwa-only';
const SNIFFING = '@better-effect/no-runtime-sniffing';
const LIBRARY_TAGS: readonly string[] = ['scope:lib', 'type:package'];
const NODE_TAGS: readonly string[] = [...LIBRARY_TAGS, 'runtime:node'];
const SOURCE = "import 'node:diagnostics_channel';\n";
const TOOLING_FILE = 'packages/tools/gamma/src/index.ts';

const roots: string[] = [];

function put(root: string, file: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
}

function tag(root: string, name: string, tags: readonly string[]): void {
  put(root, `packages/${name}/project.json`, JSON.stringify({ tags }));
}

function workspace(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'runtime-tags-'));
  roots.push(root);
  put(root, 'pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n");
  for (const name of ['alpha', 'zeta']) {
    put(root, `packages/${name}/package.json`, JSON.stringify({ name }));
    put(root, `packages/${name}/src/index.ts`, SOURCE);
  }
  return root;
}

function effective(root: string, file: string): readonly Readonly<Record<string, unknown>>[] {
  const lint = repoLint(root, LINT_CONFIG);
  return [
    rulesFromBlocks(lint.rootBlocks('oxlint'), file),
    rulesFromBlocks(lint.gateBlocks('eslint', 'changed', []), file),
  ];
}

function enforced(root: string, name: string, rule: string): readonly boolean[] {
  return effective(root, `packages/${name}/src/index.ts`).map((rules) => rules[rule] !== undefined);
}

describe('[runtime-tags] the runtime tag of a library sets its lint scope', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('[LRT941-01] only the library with the tag runtime:node loses core-mcwa-only, also when the tag moves or goes', () => {
    const root = workspace();
    const tooling: unknown[] = [];
    for (const tagged of ['alpha', 'zeta', 'none']) {
      for (const name of ['alpha', 'zeta']) {
        tag(root, name, name === tagged ? NODE_TAGS : LIBRARY_TAGS);
      }
      for (const name of ['alpha', 'zeta']) {
        const on = name !== tagged;
        expect([tagged, name, enforced(root, name, MCWA)]).toStrictEqual([tagged, name, [on, on]]);
        expect([tagged, name, enforced(root, name, SNIFFING)]).toStrictEqual([
          tagged,
          name,
          [true, true],
        ]);
      }
      tooling.push(effective(root, TOOLING_FILE));
    }
    expect(tooling[1]).toStrictEqual(tooling[0]);
    expect(tooling[2]).toStrictEqual(tooling[0]);
  });

  it('[LRT941-02] a malformed project.json stops discovery and names the file', () => {
    const root = workspace();
    put(root, 'packages/alpha/project.json', '{"tags": [');
    expect(() => repoLint(root, LINT_CONFIG)).toThrow(
      path.join('packages', 'alpha', 'project.json'),
    );
  });

  it('[LRT941-03] [regression] a missing or near tag grants nothing', () => {
    const root = workspace();
    tag(root, 'alpha', [...LIBRARY_TAGS, 'runtime:nodejs']);
    tag(root, 'zeta', ['runtime:node']);
    expect(enforced(root, 'alpha', MCWA)).toStrictEqual([true, true]);
    expect(enforced(root, 'zeta', MCWA)).toStrictEqual([true, true]);
    put(root, 'packages/alpha/project.json', '{}');
    expect(enforced(root, 'alpha', MCWA)).toStrictEqual([true, true]);
  });
});
