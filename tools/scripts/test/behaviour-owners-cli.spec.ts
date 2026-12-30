import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { main } from '../behaviour-owners.ts';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import {
  DEFAULT_LEDGER,
  writeFiles,
} from '../../../packages/tools/behaviour-coverage/test/support/behaviour-tree.ts';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';
import type { Files } from '../../../packages/tools/behaviour-coverage/test/support/behaviour-tree.ts';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../..');
const RECIPE_PATTERN = '[Rr]ecipe|airlocks/|R-\\d\\d';
const LEDGER_NAME = 'ledger.jsonl';
const RULES_NAME = 'rules.json';

function rowLine(id: string, beTarget: string, family: string): string {
  return `${JSON.stringify({ id, kind: 'spec', beTarget, family })}\n`;
}

const TREE_LEDGER = [
  rowLine('B-cache-demo-01', '@better-effect/cache: the cache op', 'Cache'),
  rowLine('B-core-list-02', '@better-effect/core: all', 'Core'),
  rowLine('B-recipes-sql-03', 'recipe R-01: SQL rows', 'Recipes'),
].join('');

const TREE_RULES = JSON.stringify({
  aliases: {},
  recipePattern: RECIPE_PATTERN,
  families: {},
  packages: {
    core: { default: 537 },
    cache: { default: 538 },
    recipes: { default: 578 },
  },
});

const captured = useConsoleCapture();

const tempRoots: string[] = [];

function treeWith(files: Files): string {
  const root = mkdtempSync(path.join(tmpdir(), 'owners-cli-'));
  tempRoots.push(root);
  writeFiles(root, files);
  return root;
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

function linesText(): string {
  return captured.lines.join('\n');
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

function totalsLineOf(text: string): string {
  const lines = text.split('\n').filter((line) => line.trim().length > 0);
  return lines.at(-1) ?? '';
}

describe('behaviour-owners cli', () => {
  it('[BO-18] --json prints one object with ascending numeric keys and ids in ledger order', async () => {
    const root = treeWith({ [LEDGER_NAME]: TREE_LEDGER, [RULES_NAME]: TREE_RULES });
    const code = await main(['--ledger', LEDGER_NAME, '--rules', RULES_NAME, '--json'], root);
    expect(code).toBe(0);
    const printed = recordOf(assertOk(await parseJson(linesText(), 'stdout')));
    expect(Object.keys(printed)).toStrictEqual(['537', '538', '578']);
    expect(printed['537']).toStrictEqual(['B-core-list-02']);
    expect(printed['538']).toStrictEqual(['B-cache-demo-01']);
    expect(printed['578']).toStrictEqual(['B-recipes-sql-03']);
  });

  it('[BO-19] the plain output has one line per sub-epic and a totals line', async () => {
    const root = treeWith({ [LEDGER_NAME]: TREE_LEDGER, [RULES_NAME]: TREE_RULES });
    const code = await main(['--ledger', LEDGER_NAME, '--rules', RULES_NAME], root);
    expect(code).toBe(0);
    const lines = linesText()
      .split('\n')
      .filter((line) => line.trim().length > 0);
    expect(lines).toHaveLength(4);
    const perPackage = lines.slice(0, 3);
    for (const line of perPackage) {
      expect(line).toMatch(/^#\d+ \d+ rows$/u);
    }
    const totals = totalsLineOf(linesText());
    expect(/(^|[^0-9])3([^0-9]|$)/u.test(totals)).toBe(true);
  });

  it('[BO-20] the repository ledger and data file map every spec and open row and the sum equals the row count', async () => {
    const code = await main([], REPOSITORY_ROOT);
    expect(code).toBe(0);
    const ledger = readFileSync(path.join(REPOSITORY_ROOT, DEFAULT_LEDGER), 'utf8');
    const expected = ledger
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .filter((line) => {
        const parsed: unknown = JSON.parse(line);
        return isRecord(parsed) && (parsed['kind'] === 'spec' || parsed['kind'] === 'open');
      });
    const totals = totalsLineOf(linesText());
    const count = String(expected.length);
    expect(new RegExp(`(^|[^0-9])${count}([^0-9]|$)`, 'u').test(totals)).toBe(true);
  });

  it('[BO-21] invalid: a missing --ledger or --rules file gives exit 2 and the path', async () => {
    const root = treeWith({ [LEDGER_NAME]: TREE_LEDGER, [RULES_NAME]: TREE_RULES });
    const ledgerCode = await main(['--ledger', 'absent.jsonl', '--rules', RULES_NAME], root);
    expect(ledgerCode).toBe(2);
    expect(linesText()).toContain('absent.jsonl');
    const rulesCode = await main(['--ledger', LEDGER_NAME, '--rules', 'absent.json'], root);
    expect(rulesCode).toBe(2);
    expect(linesText()).toContain('absent.json');
  });

  it('[BO-24] a row with no owner gives exit 1 and the id on stderr', async () => {
    const root = treeWith({
      [LEDGER_NAME]: rowLine('B-orphan-row-24', 'a row that names no package', 'Unknown'),
      [RULES_NAME]: TREE_RULES,
    });
    const code = await main(['--ledger', LEDGER_NAME, '--rules', RULES_NAME], root);
    expect(code).toBe(1);
    expect(linesText()).toContain('B-orphan-row-24');
  });

  it('[BO-25] an unknown flag gives exit 2 and a usage line', async () => {
    const root = treeWith({ [LEDGER_NAME]: TREE_LEDGER, [RULES_NAME]: TREE_RULES });
    const code = await main(['--bogus'], root);
    expect(code).toBe(2);
    expect(linesText().toLowerCase()).toContain('usage');
  });
});
