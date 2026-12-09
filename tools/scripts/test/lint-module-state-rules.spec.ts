import { readFileSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { runModuleStateReport } from '../module-state-report.ts';
import type { ModuleStateFinding } from '../module-state-report.ts';

const WORKSPACE = path.resolve(import.meta.dirname, '../../..');
const RULES_FOLDER = 'packages/lint/src/rules/';
const OPAQUE_VALUE = 'opaqueValue';
const REPORT_TIMEOUT_MS = 300_000;
const RULE_FACTORY_CALLS: readonly string[] = ['defineYagniRule('];

const DEFERRED_RULE_FILES: ReadonlySet<string> = new Set([
  'no-ambient-clock.ts',
  'no-ambient-deps.ts',
  'no-duration-string.ts',
  'no-effect-data-shape.ts',
  'no-effect-import.ts',
  'no-handle-in-op-body.ts',
  'no-instanceof-failure.ts',
  'no-instant-network-retry.ts',
  'no-leaked-secret.ts',
  'no-leaky-failure-body.ts',
  'no-magic-option-values.ts',
  'no-manual-release.ts',
  'no-nested-run.ts',
  'no-nonexhaustive-switch.ts',
  'no-platform-duplicate.ts',
  'no-shared-op-state.ts',
  'no-suspicious-duration.ts',
  'no-throw-in-op.ts',
  'no-throwing-parse.ts',
  'no-unbounded-repeat.ts',
  'no-underscore-tag.ts',
  'no-unsafe-transient.ts',
  'no-use-in-stream-callback.ts',
  'no-weakmap-side-table.ts',
  'require-abandon-after.ts',
]);

const findings: ModuleStateFinding[] = [];

function sourceLine(finding: ModuleStateFinding): string {
  const text = readFileSync(path.join(WORKSPACE, finding.file), 'utf8');
  return text.split('\n')[finding.line - 1] ?? '';
}

const isDeferred = (finding: ModuleStateFinding): boolean =>
  DEFERRED_RULE_FILES.has(finding.file.slice(RULES_FOLDER.length));

const isRuleObject = (finding: ModuleStateFinding): boolean =>
  finding.messageId === OPAQUE_VALUE &&
  RULE_FACTORY_CALLS.some((call) => sourceLine(finding).includes(call));

describe('the module state of the lint rules', () => {
  beforeAll(async () => {
    const report = await runModuleStateReport({ root: WORKSPACE });
    if (report.kind !== 'ok') unreachable('the module-state report failed');
    findings.push(
      ...report.value.findings.filter((finding) => finding.file.startsWith(RULES_FOLDER)),
    );
  }, REPORT_TIMEOUT_MS);

  it('[MR-01] [regression] the report reads the lint rules', () => {
    expect(findings.length).toBeGreaterThan(0);
  });

  it('[MR-01] every finding below packages/lint/src/rules is a rule object made by defineYagniRule', () => {
    const others = findings.filter((finding) => !isDeferred(finding) && !isRuleObject(finding));
    expect(
      others.map((finding) => `${finding.file}:${String(finding.line)} ${finding.messageId}`),
    ).toEqual([]);
  });

  it('[MR-01] no literal, regular expression or collection of the rules is left unfrozen', () => {
    const kinds = new Set(
      findings.filter((finding) => !isDeferred(finding)).map((finding) => finding.messageId),
    );
    expect([...kinds].filter((kind) => kind !== OPAQUE_VALUE)).toEqual([]);
  });
});
