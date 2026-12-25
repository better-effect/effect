import { afterEach, describe, expect, it } from '@rstest/core';
import { sourceFiles } from './support/ze-factory-scan.ts';
import { harnessWordProblems } from './support/ze-factory-harness-words.ts';
import { removeWorkspaces, workspaceWith } from './support/ze-factory-workspace.ts';

afterEach(removeWorkspaces);

describe('ze-factory harness words: unit tests generated from this BDD description: Given the sources of the contracts, domain and adapters packages under ze-factory, When they are scanned outside src/testkit folders, Then none holds a quoted claude, codex, grok or opencode or an identifier that starts with CLAUDE_ or CODEX_, and an unreadable file is reported (ZFW-01, ZFW-02, ZFW-03)', () => {
  it('[ZFW-01] no source file of ze-factory/contracts, domain or adapters outside src/testkit names a harness (valid)', () => {
    expect(sourceFiles(undefined, ['contracts', 'domain', 'adapters']).length).toBeGreaterThan(100);
    expect(harnessWordProblems()).toStrictEqual([]);
  });

  it('[ZFW-02] a synthetic domain source with a quoted codex, a CODEX_ variable and a template claude is reported, while a harness package, an app, a test and a src/testkit file are allowed (invalid)', () => {
    const root = workspaceWith({
      'domain/x/src/a.ts':
        "export const A = 'codex';\nexport const B = CODEX_HOME;\nexport const C = `claude`;\n",
      'harnesses/codex/src/a.ts': "export const A = 'codex';\n",
      'apps/cli/src/a.ts': "export const A = 'claude';\n",
      'domain/x/test/a.spec.ts': "export const A = 'grok';\n",
      'domain/x/src/testkit/a.ts': "export const A = 'opencode';\n",
      'domain/x/src/b.ts': "export const claudeLike = 'claudette';\n",
    });
    expect(harnessWordProblems(root)).toStrictEqual([
      "ze-factory/domain/x/src/a.ts: names a harness: 'codex'",
      'ze-factory/domain/x/src/a.ts: names a harness: CODEX_',
      'ze-factory/domain/x/src/a.ts: names a harness: `claude`',
    ]);
  });

  it('[ZFW-03] a .ts entry that cannot be read is reported, not skipped (exceptional)', () => {
    const root = workspaceWith({ 'adapters/x/src/ok.ts': 'export const A = 1;\n' });
    const broken = workspaceWith({ 'adapters/x/src/dir.ts/inner.txt': 'x' });
    expect(harnessWordProblems(root)).toStrictEqual([]);
    expect(harnessWordProblems(broken)).toStrictEqual([
      'ze-factory/adapters/x/src/dir.ts: the file cannot be read',
    ]);
  });
});
