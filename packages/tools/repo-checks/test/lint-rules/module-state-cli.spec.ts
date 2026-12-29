import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  MODULE_STATE_RULE,
  runModuleStateReport,
} from '@better-effect/tools-lint-rules/module-state-report';
import { MODULE_STATE_SETTINGS } from './support/lint-rules-targets.ts';

const WORKSPACE = path.resolve(import.meta.dirname, '../../../../..');
const CLI_SOURCES = 'packages/cli/src';
const ENTRY_NAME = 'index.ts';
const REPORT_TIMEOUT_MS = 60_000;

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
      const report = await runModuleStateReport({ root: WORKSPACE, ...MODULE_STATE_SETTINGS });
      expect(report.kind).toBe('ok');
      const findings = report.kind === 'ok' ? report.value.findings : [];
      const inCli = findings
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
