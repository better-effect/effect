import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { lineCount, relativeTargets } from './support/module-split.ts';

const RULES_DIR = resolve(import.meta.dirname, '../src/rules');
const ENTRY_NAME = 'migrate-cli.ts';
const ENTRY_PATH = join(RULES_DIR, ENTRY_NAME);
const MODULE_LINE_LIMIT = 400;

const ENTRY_EXPORTS: readonly string[] = ['migrateCliRule'];

const MODULE_EXPORTS: Readonly<Record<string, readonly string[]>> = {
  'migrate-cli/bindings.ts': ['cliBindingsOf', 'cliMemberOf', 'platformBindingsOf'],
  'migrate-cli/flags.ts': ['flagOf'],
  'migrate-cli/commands.ts': ['commandsOf'],
  'migrate-cli/run-site.ts': ['runSiteOf'],
  'migrate-cli/emit.ts': ['argsText', 'commandText', 'handlerText', 'runText'],
  'migrate-cli/edits.ts': ['treeEdits'],
  'migrate-cli/command-chain.ts': ['commandChainOf'],
  'migrate-cli/references.ts': ['readsOutside'],
  'migrate-cli/quoted-text.ts': ['propertyKey', 'quotedText'],
};
const MODULE_NAMES = Object.keys(MODULE_EXPORTS);

const rulePath = (name: string): string => join(RULES_DIR, name);

const missingModules = (): readonly string[] =>
  MODULE_NAMES.filter((name) => !existsSync(rulePath(name)));

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

async function load(name: string): Promise<Readonly<Record<string, unknown>>> {
  const loaded: unknown = await import(pathToFileURL(rulePath(name)).href);
  assert(isObject(loaded), `${name} did not load as a module`);
  return loaded;
}

const targetsOf = (name: string): readonly string[] =>
  relativeTargets(rulePath(name), readFileSync(rulePath(name), 'utf8'));

describe('lint/migrate-cli-modules', () => {
  it('[MCM-01] [regression] the entry exports only the rule (valid)', async () => {
    const entry = await load(ENTRY_NAME);
    expect(Object.keys(entry).toSorted()).toStrictEqual(ENTRY_EXPORTS);
  });

  it('[MCM-02] each of the nine modules exists and exports its own names (valid)', async () => {
    expect(missingModules()).toStrictEqual([]);
    for (const [name, exported] of Object.entries(MODULE_EXPORTS)) {
      expect(Object.keys(await load(name)), name).toStrictEqual(
        expect.arrayContaining([...exported]),
      );
    }
  });

  it('[MCM-03] the entry and its nine modules stay within 400 lines (exceptional)', () => {
    const full = 'line\n'.repeat(MODULE_LINE_LIMIT);
    expect(lineCount(`${full}line\n`)).toBe(MODULE_LINE_LIMIT + 1);
    expect(lineCount(`${full}line`)).toBe(MODULE_LINE_LIMIT + 1);

    expect(missingModules()).toStrictEqual([]);
    const tooLong = [ENTRY_NAME, ...MODULE_NAMES].filter(
      (name) => lineCount(readFileSync(rulePath(name), 'utf8')) > MODULE_LINE_LIMIT,
    );
    expect(tooLong).toStrictEqual([]);
  });

  it('[MCM-04] the entry depends on the modules and none of them points back (invalid)', () => {
    const spelling = join(RULES_DIR, 'migrate-cli', 'bindings.ts');
    expect(
      relativeTargets(spelling, "import type { YagniRule } from '../migrate-cli.js';"),
    ).toStrictEqual([ENTRY_PATH]);
    expect(missingModules()).toStrictEqual([]);
    for (const name of MODULE_NAMES) {
      expect(targetsOf(name), name).not.toContain(ENTRY_PATH);
    }
    const needed = ['bindings', 'commands', 'run-site', 'edits'].map((name) =>
      rulePath(`migrate-cli/${name}.ts`),
    );
    expect(targetsOf(ENTRY_NAME)).toStrictEqual(expect.arrayContaining(needed));
  });
});
