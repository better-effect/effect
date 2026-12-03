/*
Feature: tools/scripts/module-state-cli, no module-level mutable state in cli (QG-04.2, owner decision Q24)

  The report of the rule `local/no-module-state` reads this repository. For the package cli it must list
  nothing, and no source of cli may silence the rule instead.
  This is repository tooling with no upstream behaviour (ST-46), so no scenario has a @B- or @upstream tag.

  Scenario: [MSC-01] the report lists nothing below packages/cli/src (valid)
    Given this repository
    When the module state report reads it
    Then no finding names a file below `packages/cli/src`

  Scenario: [MSC-02] [regression] no cli source silences the rule (invalid)
    Given every file below `packages/cli/src`, the entry `index.ts` among them
    Then none of them holds the text `local/no-module-state`

Unit tests are generated from this BDD description.
*/

import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { MODULE_STATE_RULE, runModuleStateReport } from '../module-state-report.ts';

// the `tools` test target runs in `tools/`, so every path starts at the workspace root
const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const CLI_SOURCES = 'packages/cli/src';
const ENTRY_NAME = 'index.ts';
const REPORT_TIMEOUT_MS = 60_000;

/** The paths of every file below the cli sources, relative to them. */
function cliSourceFiles(): readonly string[] {
  const root = path.join(WORKSPACE, CLI_SOURCES);
  return readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) =>
    statSync(path.join(root, name)).isFile(),
  );
}

const textOf = (name: string): string =>
  readFileSync(path.join(WORKSPACE, CLI_SOURCES, name), 'utf8');

describe('module state of cli', () => {
  it(
    '[MSC-01] the report lists nothing below packages/cli/src (valid)',
    async () => {
      const report = await runModuleStateReport({ root: WORKSPACE });
      const inCli = report.findings
        .filter((finding) => finding.file.startsWith(`${CLI_SOURCES}/`))
        .map((finding) => `${finding.file}:${String(finding.line)} ${finding.messageId}`);
      expect(inCli).toEqual([]);
    },
    REPORT_TIMEOUT_MS,
  );

  it('[MSC-02] [regression] no cli source silences the rule (invalid)', () => {
    const files = cliSourceFiles();
    expect(files).toContain(ENTRY_NAME);
    expect(files.filter((name) => textOf(name).includes(MODULE_STATE_RULE))).toEqual([]);
  });
});
