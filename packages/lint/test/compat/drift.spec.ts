import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { ALL_ROWS } from '../../src/catalogue/generated.ts';
import { compatDrift } from '../../src/compat/drift.ts';
import type { CompatDriftFinding, CompatDriftInput } from '../../src/compat/drift.ts';
import { generateCompat, markerIDsIn, renderPiece } from '../../src/compat/generate.ts';
import type { CompatOutput, CompatPieceTexts } from '../../src/compat/generate.ts';
import { compatMarker, compatTable } from '../../src/compat/table.ts';
import type { CompatPiece } from '../../src/compat/table.ts';
import { isRecord } from '../../src/kit/ast.ts';
import { PLUGIN_PREFIX, presets } from '../../src/presets.ts';
import { rules } from '../../src/rules/index.ts';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '../..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const SOURCE_ROOT = path.join(PACKAGE_ROOT, 'src');
const GENERATED = 'packages/lint/src/compat/generated.ts';
const GUIDE = 'docs/migration/effect-to-better-effect.md';
const GEN_COMMAND = 'pnpm --filter @better-effect/lint gen:compat';
const FIRST_RULE = 'no-legacy-sequential-concurrency';
const WIRE = 'wire-tag';
const WIRE_RULE = `no-legacy-${WIRE}`;

const textOf = (file: string): string => readFileSync(path.join(REPO_ROOT, file), 'utf8');

const markerIDsOfSources = (): readonly string[] =>
  readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.startsWith(`compat${path.sep}`))
    .toSorted()
    .flatMap((file) => markerIDsIn(readFileSync(path.join(SOURCE_ROOT, file), 'utf8')));

const repositoryOutput = (): CompatOutput =>
  generateCompat({
    rows: compatTable(),
    handWrittenIds: ALL_ROWS.map((entry) => entry.id),
    markerIds: markerIDsOfSources(),
  });

const guideBlockOf = (guide: string): string =>
  /<!-- generated:compat -->\n([\s\S]*?)<!-- \/generated:compat -->/.exec(guide)?.[1] ?? '';

function completeInput(): CompatDriftInput {
  const output = repositoryOutput();
  return {
    rows: compatTable(),
    generated: output.generated,
    ruleIds: compatTable().map((entry) => entry.ruleId),
    preset: Object.fromEntries(
      compatTable().map((entry) => [`${PLUGIN_PREFIX}/${entry.ruleId}`, 'warn']),
    ),
    guideBlock: output.guideBlock,
  };
}

const pieceOf = (ruleId: string): CompatPiece =>
  compatTable().find((entry) => entry.ruleId === ruleId) ??
  panic(new Error(`no compat row for ${ruleId}`));

const textsOf = (ruleId: string): CompatPieceTexts => renderPiece(pieceOf(ruleId));

const findingOf = (row: string, part: CompatDriftFinding['part']): CompatDriftFinding => ({
  row,
  part,
  message: `${row}: ${part} differs from the compat table; run \`${GEN_COMMAND}\``,
});

function changed(text: string, from: string, to: string): string {
  const next = text.replace(from, to);
  expect(next).not.toBe(text);
  return next;
}

describe('[compat-drift][DL-219] the generated compat outputs agree with the compat table', () => {
  it('[CPD-01] the generated rows file is the generator output for the repository input, byte for byte', () => {
    const fresh = repositoryOutput().generated;
    expect(textOf(GENERATED) === fresh, `${GENERATED} is stale: run ${GEN_COMMAND}`).toBe(true);
  });

  it('[CPD-02] the compat block of the migration guide is the generator output', () => {
    const fresh = repositoryOutput().guideBlock;
    expect(guideBlockOf(textOf(GUIDE)).trim(), `run ${GEN_COMMAND}`).toBe(fresh.trim());
  });

  it('[CPD-03] the repository files have no drift finding', () => {
    const findings = compatDrift({
      rows: compatTable(),
      generated: textOf(GENERATED),
      ruleIds: Object.keys(rules),
      preset: presets['migrate-from-effect'],
      guideBlock: guideBlockOf(textOf(GUIDE)),
    });
    expect(findings.map((finding) => finding.message)).toStrictEqual([]);
  });

  it('[CPD-04] a hand edit inside the generated row of one piece is a finding of that rule only', () => {
    const input = completeInput();
    expect(compatDrift(input)).toStrictEqual([]);
    const generated = changed(input.generated, 'one-at-a-time default here', 'edited by hand here');
    expect(compatDrift({ ...input, generated })).toStrictEqual([
      findingOf(FIRST_RULE, 'generated-row'),
    ]);
  });

  it('[CPD-05] a row with no generated row is a finding that names it', () => {
    const input = completeInput();
    const generated = changed(input.generated, textsOf(FIRST_RULE).row, '');
    expect(compatDrift({ ...input, generated })).toStrictEqual([
      findingOf(FIRST_RULE, 'generated-row'),
    ]);
  });

  it('[CPD-06] a row with no registered rule is a finding that names it', () => {
    const input = completeInput();
    const ruleIds = input.ruleIds.filter((id) => id !== FIRST_RULE);
    expect(compatDrift({ ...input, ruleIds })).toStrictEqual([findingOf(FIRST_RULE, 'rule')]);
  });

  it('[CPD-07] a row with no preset entry, or an entry that is not a warning, is a finding that names it', () => {
    const input = completeInput();
    const id = `${PLUGIN_PREFIX}/${FIRST_RULE}`;
    const missing = Object.fromEntries(Object.entries(input.preset).filter(([key]) => key !== id));
    for (const preset of [missing, { ...input.preset, [id]: 'error' as const }]) {
      expect(compatDrift({ ...input, preset })).toStrictEqual([findingOf(FIRST_RULE, 'preset')]);
    }
  });

  it('[CPD-08] a row with no guide heading is a finding that names it', () => {
    const input = completeInput();
    const guideBlock = changed(input.guideBlock, `### rule-${FIRST_RULE}\n`, '');
    expect(compatDrift({ ...input, guideBlock })).toStrictEqual([
      findingOf(FIRST_RULE, 'doc-page'),
    ]);
  });

  it('[CPD-09] .gitattributes ties the generated rows to their generator script and to this spec', () => {
    const lines = textOf('.gitattributes')
      .split('\n')
      .filter((line) => line.startsWith(`${GENERATED} `));
    expect(lines).toStrictEqual([
      `${GENERATED} linguist-generated=true generator=script:packages/lint/package.json:gen:compat gate=spec:packages/lint/test/compat/drift.spec.ts`,
    ]);
  });

  it('[CPD-10] the lint test target runs again when the guide or .gitattributes changes', () => {
    const project: unknown = JSON.parse(textOf('packages/lint/project.json'));
    const targets = isRecord(project) && isRecord(project['targets']) ? project['targets'] : {};
    const test = isRecord(targets['test']) ? targets['test'] : {};
    expect(test['inputs']).toContain(`{workspaceRoot}/${GUIDE}`);
    expect(test['inputs']).toContain('{workspaceRoot}/.gitattributes');
  });

  it('[CPD-11] a guide section with other decisions and the same heading and fix is a doc-page finding', () => {
    const input = completeInput();
    const decisions = pieceOf(WIRE_RULE).decisions.join(', ');
    const guideBlock = changed(input.guideBlock, `(${decisions})`, '(DL-1)');
    expect(compatDrift({ ...input, guideBlock })).toStrictEqual([findingOf(WIRE_RULE, 'doc-page')]);
  });

  it('[CPD-12] a changed or empty marker value with an untouched row is a marker finding', () => {
    const input = completeInput();
    const entry = textsOf(WIRE_RULE).marker;
    const marker = compatMarker(WIRE) ?? '';
    for (const value of ['another marker text', '']) {
      const generated = changed(input.generated, entry, entry.replace(marker, value));
      expect(compatDrift({ ...input, generated }), value).toStrictEqual([
        findingOf(WIRE_RULE, 'marker'),
      ]);
    }
  });

  it('[CPD-13] a member taken out of the rule name union is a rule-name finding', () => {
    const input = completeInput();
    const generated = changed(input.generated, textsOf(WIRE_RULE).ruleName, '');
    expect(compatDrift({ ...input, generated })).toStrictEqual([findingOf(WIRE_RULE, 'rule-name')]);
  });

  it('[CPD-14] a change of the shared fields is one generated-row finding for each rule, in table order', () => {
    const input = completeInput();
    const expected = compatTable().map((entry) => findingOf(entry.ruleId, 'generated-row'));
    const generated = changed(input.generated, "fix: 'none'", "fix: 'fix'");
    expect(compatDrift({ ...input, generated })).toStrictEqual(expected);
    const both = changed(generated, "Effect's wire shape", 'an edited shape');
    expect(compatDrift({ ...input, generated: both })).toStrictEqual(expected);
  });
});
