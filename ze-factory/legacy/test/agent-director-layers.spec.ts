import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import {
  importsOf,
  isMixed,
  isShim,
  isUpward,
  ownerOf,
  scanLayers,
  sourcesOf,
} from './support/agent-director/layers.ts';
import type { Owner } from './support/agent-director/layers.ts';

const SOURCE = path.resolve(import.meta.dirname, '../agent-director/src');
const TELEMETRY_STEP = 'W5: the director takes a TelemetryReader from its caller';
const KNOWN: Readonly<Record<string, string>> = Object.freeze({
  'wiring-deps.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'wiring-finish.ts (director) -> airlocks/attempts.ts (host-node)':
    'W5: deps.attempts becomes required and the CLI builds it',
  'wiring-finish.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'wiring-jobs.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
  'wiring.ts (director) -> telemetry.ts (telemetry)': TELEMETRY_STEP,
});

const real = scanLayers(sourcesOf(SOURCE));

function sourcesWith(files: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
  return new Map(Object.entries(files));
}

const HARNESS_WORDS: Readonly<RegExp> = Object.freeze(/claude|codex|grok|opencode/iu);
const HARNESS_HOME = (file: string): boolean =>
  file.startsWith('harness/') || file === 'cli-harnesses.ts';

function namedOutside(sources: ReadonlyMap<string, string>): readonly string[] {
  return [...sources]
    .filter(([file, text]) => !HARNESS_HOME(file) && HARNESS_WORDS.test(text))
    .map(([file]) => file)
    .toSorted();
}

const IMPORT_TEXT = (target: string): string => `import type { X } from './${target}';\n`;

describe('layers: unit tests generated from this BDD description: Given the modules of ze-factory/legacy/agent-director/src and the package each one will move to, When the relative imports are scanned, Then every module has an owner (ADLY-01), the imports that point to a higher or forbidden sibling owner are a subset of the explicit shrinking list of known edges, so a new upward import fails (ADLY-02), a claims module that imports the director and a harness that imports another harness are flagged while a downward import is not (ADLY-03), a module without an owner and an import of a missing file are reported and not skipped (ADLY-04), no module outside the harness folder and the harness list names a harness (ADLY-05), and a file that only re-exports from a ze-factory package is a shim with no edges while a file that mixes such a re-export with other statements is reported (ADLY-06)', () => {
  it('[ADLY-01] every module of the agent-director has an owner and no import points to a missing file (valid)', () => {
    expect(real.unowned).toEqual([]);
    expect(real.missing).toEqual([]);
    expect(real.mixed).toEqual([]);
    expect(ownerOf('claim-types.ts')).toBe('claims');
    expect(ownerOf('sweep-lines.ts')).toBe('jobs');
  });

  it('[ADLY-02] the upward imports are a subset of the known list, and each known edge names the step that removes it (valid)', () => {
    expect(real.upward.filter((edge) => !Object.keys(KNOWN).includes(edge))).toEqual([]);
    expect(Object.values(KNOWN).every((step) => /^(?:S3[a-e]|W[1-5]|S[4-7])/u.test(step))).toBe(
      true,
    );
  });

  it('[ADLY-03] an edge from claims to the director and an edge from one harness to another are flagged, a downward edge is not (invalid)', () => {
    const owners: Readonly<Record<string, Owner>> = {
      'claim.ts': 'claims',
      'steps.ts': 'director',
      'harness/opencode.ts': 'harness-opencode',
      'harness/claude.ts': 'harness-claude',
      'work-order.ts': 'work-order',
    };
    const found = scanLayers(
      sourcesWith({
        'claim.ts': IMPORT_TEXT('steps.ts'),
        'steps.ts': IMPORT_TEXT('claim.ts'),
        'harness/opencode.ts': IMPORT_TEXT('claude.ts'),
        'harness/claude.ts': '',
        'work-order.ts': "export { X } from './claim.ts';\n",
      }),
      (file) => owners[file],
    );
    expect(found.upward).toEqual([
      'claim.ts (claims) -> steps.ts (director)',
      'harness/opencode.ts (harness-opencode) -> harness/claude.ts (harness-claude)',
    ]);
    expect(isUpward('claims', 'director')).toBe(true);
    expect(isUpward('director', 'claims')).toBe(false);
    expect(isUpward('claims', 'claims')).toBe(false);
    expect(isUpward('herdr', 'model')).toBe(false);
    expect(isUpward('herdr', 'git')).toBe(true);
    expect(isUpward('cli', 'director')).toBe(false);
  });

  it('[ADLY-04] a module with no owner and an import of a missing file are reported, not skipped (exceptional)', () => {
    const found = scanLayers(
      sourcesWith({ 'stranger.ts': IMPORT_TEXT('ghost.ts'), 'steps.ts': '' }),
      (file) => (file === 'steps.ts' ? 'director' : undefined),
    );
    expect(found.unowned).toEqual(['stranger.ts']);
    expect(found.missing).toEqual(['stranger.ts -> ./ghost.ts']);
    expect(found.upward).toEqual([]);
    expect(
      importsOf(
        "import a from 'node:path';\nexport type { B } from '../up.ts';\nconst c = await import('./lazy.ts');\n",
      ),
    ).toEqual(['../up.ts', './lazy.ts']);
    expect(importsOf('')).toEqual([]);
  });

  it('[ADLY-05] no module outside the harness folder and the harness list of the command line names Claude, Codex, Grok or OpenCode (valid, invalid)', () => {
    const sources = sourcesOf(SOURCE);
    expect(sources.size).toBeGreaterThan(100);
    expect(namedOutside(sources)).toEqual([]);
    expect(
      namedOutside(
        sourcesWith({
          'steps.ts': "const a = 'Codex';\n",
          'summary.ts': 'const CLAUDE_X = 1;\n',
          'harness/codex.ts': "const a = 'codex';\n",
          'cli-harnesses.ts': "const a = 'grok';\n",
          'model.ts': 'const fine = 1;\n',
        }),
      ),
    ).toEqual(['steps.ts', 'summary.ts']);
  });

  it('[ADLY-06] a file that only re-exports from a ze-factory package is a shim with no edges, and a file that mixes a re-export with another statement is reported (valid, invalid)', () => {
    const shim =
      "export { claim } from '@better-effect/zf-claims/internal/claim.ts';\nexport type { ClaimInput } from '@better-effect/zf-claims/internal/claim.ts';\n";
    const wrapped =
      "export {\n  claim,\n  claimForFreeSlots,\n} from '@better-effect/zf-claims/internal/claim.ts';\n";
    const owners: Readonly<Record<string, Owner>> = {
      'claim.ts': 'claims',
      'steps.ts': 'director',
      'mixed.ts': 'claims',
    };
    const found = scanLayers(
      sourcesWith({
        'claim.ts': shim,
        'steps.ts': IMPORT_TEXT('claim.ts') + wrapped,
        'mixed.ts': `${shim}const extra = 1;\n`,
      }),
      (file) => owners[file],
    );
    expect(found.shims).toEqual(['claim.ts']);
    expect(found.mixed).toEqual(['mixed.ts', 'steps.ts']);
    expect(found.upward).toEqual([]);
    expect(isShim(wrapped)).toBe(true);
    expect(isShim(`${shim}export const NAMED = 1;\n`)).toBe(false);
    expect(isShim('')).toBe(false);
    expect(isMixed("import { x } from './x.ts';\n")).toBe(false);
    expect(isMixed(shim)).toBe(false);
  });
});
