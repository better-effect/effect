import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const PACKAGE = 'packages/tools/behaviour-coverage';
const ENTRY = `${PACKAGE}/src/main.ts`;
const OLD_SCRIPT = 'tools/scripts/behaviour-coverage.ts';
const REMOVED_TEXTS: readonly string[] = ['BehaviourCoverageExit', 'args[index]'];
const LINT_LISTS: readonly string[] = Object.freeze([
  'eslint.config.ts',
  '.oxlintrc.json',
  'tools/config/lint/scopes.ts',
]);

function textOf(file: string): string {
  return readFileSync(path.join(ROOT, file), 'utf8');
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

async function jsonOf(file: string): Promise<Readonly<Record<string, unknown>>> {
  return recordOf(assertOk(await parseJson(textOf(file), file)));
}

function keysOf(value: unknown): readonly string[] {
  return Object.keys(recordOf(value)).toSorted();
}

describe('behaviour-coverage package', () => {
  it('[BCP-01] [regression] the manifest is private, needs only the kernel, the entry package, the tools io package and typescript and exports one entry', async () => {
    const manifest = await jsonOf(`${PACKAGE}/package.json`);
    expect(manifest).toMatchObject({
      name: '@better-effect/tools-behaviour-coverage',
      private: true,
    });
    expect(keysOf(manifest['dependencies'])).toStrictEqual([
      '@better-effect/kernel',
      '@better-effect/tools-entry',
      '@better-effect/tools-io',
      'typescript',
    ]);
    expect(keysOf(manifest['exports'])).toStrictEqual(['.', './package.json']);
  });

  it('[BCP-02] the Nx project runs the entry uncached after the builds it needs', async () => {
    expect(await jsonOf(`${PACKAGE}/project.json`)).toMatchObject({
      name: 'tools-behaviour-coverage',
      tags: ['scope:tooling'],
      targets: {
        run: {
          cache: false,
          dependsOn: ['^build'],
          options: {
            command: `node ${ENTRY} --rows ai-plans/rows --ledger docs/specs/behaviour-ledger-all.jsonl --packages-root packages --base origin/main`,
          },
        },
      },
    });
  });

  it('[BCP-03] the repository gate target runs the packaged tool', async () => {
    expect(await jsonOf('tools/project.json')).toMatchObject({
      targets: {
        'behaviour-coverage': { options: { command: 'nx run tools-behaviour-coverage:run' } },
      },
    });
  });

  it('[BCP-05] the old script is gone and no lint list names it', () => {
    expect(existsSync(path.join(ROOT, OLD_SCRIPT))).toBe(false);
    expect(LINT_LISTS.filter((file) => textOf(file).includes(OLD_SCRIPT))).toStrictEqual([]);
  });

  it('[BCP-06] [regression] the entry is one runTool call and no argument loop or exit class is left', () => {
    const statements = textOf(ENTRY)
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('import '));
    expect(statements).toStrictEqual(['runTool(checkBehaviourCoverage, EXIT_CODES);']);
    const sources = readdirSync(path.join(ROOT, PACKAGE, 'src'), {
      encoding: 'utf8',
      recursive: true,
    }).filter((file) => file.endsWith('.ts'));
    const left = sources.filter((file) => {
      const text = textOf(`${PACKAGE}/src/${file}`);
      return REMOVED_TEXTS.some((removed) => text.includes(removed));
    });
    expect(left).toStrictEqual([]);
  });
});
