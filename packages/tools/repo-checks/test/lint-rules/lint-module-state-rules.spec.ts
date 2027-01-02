import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { runModuleStateReport } from '@better-effect/tools-lint-rules/module-state-report';
import type { ModuleStateFinding } from '@better-effect/tools-lint-rules/module-state-report';
import { MODULE_STATE_SETTINGS } from './support/lint-rules-targets.ts';

const WORKSPACE = path.resolve(import.meta.dirname, '../../../../..');
const RULES_FOLDER = 'packages/lint/src/rules/';
const REPORT_TIMEOUT_MS = 300_000;

const findings: ModuleStateFinding[] = [];

describe('the module state of the lint rules', () => {
  beforeAll(async () => {
    const report = await runModuleStateReport({ root: WORKSPACE, ...MODULE_STATE_SETTINGS });
    if (report.kind !== 'ok') unreachable('the module-state report failed');
    findings.push(
      ...report.value.findings.filter((finding) => finding.file.startsWith(RULES_FOLDER)),
    );
  }, REPORT_TIMEOUT_MS);

  it('[MR-01] the report finds no module state in the lint rules', () => {
    expect(
      findings.map((finding) => `${finding.file}:${String(finding.line)} ${finding.messageId}`),
    ).toEqual([]);
  });
});
