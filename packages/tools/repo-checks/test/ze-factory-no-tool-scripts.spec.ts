import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import {
  commitAll,
  fixtureGit,
  isolatedGitEnvironment,
  writeTree,
} from '@better-effect/tools-test-support/isolated-git';
import { REPOSITORY_ROOT } from '../src/index.ts';
import {
  addedScriptFiles,
  addedScriptProblems,
  BASE_REF,
  filesOf,
  SAMPLE_FILES,
  toolScriptProblems,
} from './support/ze-factory-tool-scripts.ts';
import { removeWorkspaces, workspaceWith } from './support/ze-factory-workspace.ts';

const MOVED_FILES: readonly string[] = Object.freeze([
  'tools/scripts/new-package-templates.ts',
  'tools/scripts/new-package.ts',
  'tools/scripts/setup-otel.sh',
  'tools/scripts/test/check-boundaries-zf.spec.ts',
  'tools/scripts/test/lowered-using.spec.ts',
  'tools/scripts/test/new-package.spec.ts',
  'tools/scripts/test/otel-report-compare.spec.ts',
  'tools/scripts/test/otel-report-entries.spec.ts',
  'tools/scripts/test/otel-report-harness.spec.ts',
  'tools/scripts/test/otel-report-provider-stopped.spec.ts',
  'tools/scripts/test/otel-report-slow.spec.ts',
  'tools/scripts/test/otel-report-targets.spec.ts',
  'tools/scripts/test/otel-report-usage.spec.ts',
  'tools/scripts/test/otel-report-vendors.spec.ts',
  'tools/scripts/test/otel-report.spec.ts',
  'tools/scripts/test/support/otel-recorded.ts',
  'tools/scripts/test/support/otel-report-ops.ts',
  'tools/scripts/test/worker-report-t3.spec.ts',
  'tools/scripts/test/worker-report.spec.ts',
]);
const DOC_SAMPLES_GROUP: readonly string[] = Object.freeze([
  'tools/scripts/airlocks/doc-sample-io.ts',
  'tools/scripts/doc-sample-blocks.ts',
  'tools/scripts/doc-sample-guard.ts',
  'tools/scripts/doc-sample-model.ts',
  'tools/scripts/doc-sample-report.ts',
  'tools/scripts/doc-sample-run.ts',
  'tools/scripts/docs-samples.ts',
  'tools/scripts/test/doc-sample-blocks.spec.ts',
  'tools/scripts/test/doc-sample-gate.spec.ts',
  'tools/scripts/test/doc-sample-guard.spec.ts',
  'tools/scripts/test/doc-sample-report.spec.ts',
  'tools/scripts/test/doc-sample-run.spec.ts',
  'tools/scripts/test/docs-samples.spec.ts',
  'tools/scripts/test/support/doc-sample-fixture.ts',
]);
const GENERATED_PATHS_GROUP: readonly string[] = Object.freeze([
  'tools/scripts/generated-paths-attributes.ts',
  'tools/scripts/generated-paths.ts',
  'tools/scripts/test/generated-paths.spec.ts',
]);
const DELETED_FILES: readonly string[] = Object.freeze([
  'tools/scripts/frozen-rename.ts',
  'tools/scripts/test/support/rename-repair.ts',
]);
const CHANGED_FILES_GROUP: readonly string[] = Object.freeze([
  'tools/scripts/changed-lint-files.ts',
  'tools/scripts/touched-gate.ts',
  'tools/scripts/test/changed-lint-files.spec.ts',
  'tools/scripts/test/touched-gate.spec.ts',
  'tools/scripts/test/support/lint-api-root.ts',
  'tools/scripts/test/support/no-stubs-fixtures.ts',
  'tools/scripts/test/support/pr-frozen.ts',
]);
const PR_SIZE_GROUP: readonly string[] = Object.freeze([
  'tools/scripts/pr-size-claims.ts',
  'tools/scripts/pr-size-rename.ts',
  'tools/scripts/pr-size.ts',
  'tools/scripts/rename-text.ts',
  'tools/scripts/test/frozen-rename.spec.ts',
  'tools/scripts/test/pr-size-formatter.spec.ts',
  'tools/scripts/test/pr-size-rename.spec.ts',
  'tools/scripts/test/pr-size-spec-lines.spec.ts',
  'tools/scripts/test/pr-size-wiring.spec.ts',
  'tools/scripts/test/pr-size.spec.ts',
  'tools/scripts/test/support/pr-size.ts',
]);
const LINT_RULES_GROUP: readonly string[] = Object.freeze([
  'tools/scripts/airlocks/lint-rule-rows-io.ts',
  'tools/scripts/airlocks/module-state-io.ts',
  'tools/scripts/check-lint-rule-rows.ts',
  'tools/scripts/lint-host-run.ts',
  'tools/scripts/lint-rule-rows-error.ts',
  'tools/scripts/lint-rule-rows.ts',
  'tools/scripts/module-state-report.ts',
  'tools/scripts/render-rules-page.ts',
  'tools/scripts/test/check-lint-rule-rows.spec.ts',
  'tools/scripts/test/exact-message-assertion.spec.ts',
  'tools/scripts/test/lint-host-run.spec.ts',
  'tools/scripts/test/lint-module-state-kit.spec.ts',
  'tools/scripts/test/lint-module-state-rules.spec.ts',
  'tools/scripts/test/module-state-cli.spec.ts',
  'tools/scripts/test/module-state-io.spec.ts',
  'tools/scripts/test/module-state-report.spec.ts',
  'tools/scripts/test/module-state-root.spec.ts',
  'tools/scripts/test/module-state-sweep.spec.ts',
  'tools/scripts/test/no-file-wide-disable.spec.ts',
  'tools/scripts/test/no-guard-copy.spec.ts',
  'tools/scripts/test/no-module-state-fix.spec.ts',
  'tools/scripts/test/no-module-state.spec.ts',
  'tools/scripts/test/render-rules-page.spec.ts',
  'tools/scripts/test/rethrow-sites.spec.ts',
  'tools/scripts/test/side-table-disables.spec.ts',
  'tools/scripts/test/support/guard-copy-lint.ts',
  'tools/scripts/test/support/local-rule-lint.ts',
  'tools/scripts/test/support/module-state-lint.ts',
]);
const CONFIG_FILE = 'ze-factory/config/ze-factory.json';
const MIN_FILES = 300;
const roots: string[] = [];

afterEach(() => {
  removeWorkspaces();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function readJSON(file: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8'));
  return parsed;
}

function commandOf(key: string): readonly string[] {
  const config = readJSON(CONFIG_FILE);
  const command = isRecord(config) ? config[key] : undefined;
  return Array.isArray(command) ? command.map(String) : [];
}

function rootScripts(): readonly string[] {
  const manifest = readJSON('package.json');
  const scripts = isRecord(manifest) ? manifest['scripts'] : undefined;
  return isRecord(scripts) ? Object.keys(scripts) : [];
}

function repositoryWith(
  base: Readonly<Record<string, string>>,
  withBaseRef: boolean,
): { readonly root: string; readonly environment: ReturnType<typeof isolatedGitEnvironment> } {
  const root = mkdtempSync(path.join(tmpdir(), 'zns-git-'));
  roots.push(root);
  const environment = isolatedGitEnvironment(root);
  fixtureGit(root, ['init', '--quiet'], environment);
  commitAll(root, base, environment);
  if (withBaseRef)
    fixtureGit(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD'], environment);
  return { root, environment };
}

describe('ze-factory and tools/scripts', () => {
  it('[ZNS-01] no file of ze-factory names a path under tools/scripts, except the listed sample files of the tests (valid)', () => {
    expect(filesOf().length).toBeGreaterThan(MIN_FILES);
    expect(toolScriptProblems()).toStrictEqual([]);
  });

  it('[ZNS-02] this branch adds no file under tools/scripts, and no moved spec or script stays at its old path (valid)', () => {
    expect(addedScriptProblems()).toStrictEqual([]);
    expect(
      MOVED_FILES.filter((file) => existsSync(path.join(REPOSITORY_ROOT, file))),
    ).toStrictEqual([]);
  });

  it('[ZNS-03] a source, a config, a doc, an unlisted test and a listed sample outside a test folder are reported, and a listed sample in a test folder is not (invalid)', () => {
    const [sample = ''] = SAMPLE_FILES;
    const root = workspaceWith({
      'domain/x/src/a.ts': "export const A = 'tools/scripts/x.ts';\n",
      'config/ze-factory.json': '{ "redScope": ["node", "tools/scripts/check-red-scope.ts"] }\n',
      'docs/runner/gates.md': 'Run `tools/scripts/x.ts`.\n',
      'domain/x/test/other.spec.ts': "export const B = 'tools/scripts/x.ts';\n",
      [sample]: "export const C = 'tools/scripts/x.ts';\n",
      [sample.replace('/test/', '/src/')]: "export const D = 'tools/scripts/x.ts';\n",
      'domain/x/src/clean.ts': "export const E = 'tools/config/x.ts';\n",
      'domain/x/node_modules/y/index.js': "module.exports = 'tools/scripts/x.ts';\n",
    });
    expect(toolScriptProblems(root)).toStrictEqual([
      `ze-factory/${sample.replace('/test/', '/src/')}: names a path under tools/scripts`,
      'ze-factory/config/ze-factory.json: names a path under tools/scripts',
      'ze-factory/docs/runner/gates.md: names a path under tools/scripts',
      'ze-factory/domain/x/src/a.ts: names a path under tools/scripts',
      'ze-factory/domain/x/test/other.spec.ts: names a path under tools/scripts',
    ]);
  });

  it('[ZNS-04] a repository with a committed and an untracked new file under tools/scripts reports both, and an edit, a file elsewhere and a repository with no new file report nothing (invalid, valid)', () => {
    const { root, environment } = repositoryWith(
      { 'tools/scripts/a.ts': 'one\n', 'tools/scripts/test/a.spec.ts': 'one\n' },
      true,
    );
    expect(addedScriptFiles(root)).toStrictEqual({ kind: 'ok', files: [] });
    commitAll(
      root,
      { 'tools/scripts/a.ts': 'two\n', 'tools/other/d.ts': 'new\n', 'tools/scripts/b.ts': 'new\n' },
      environment,
    );
    writeTree(root, { 'tools/scripts/test/c.spec.ts': 'new\n' });
    expect(addedScriptFiles(root)).toStrictEqual({
      kind: 'ok',
      files: ['tools/scripts/b.ts', 'tools/scripts/test/c.spec.ts'],
    });
    expect(addedScriptProblems(root)).toStrictEqual([
      `tools/scripts/b.ts: ${BASE_REF} does not have this file; add no file under tools/scripts`,
      `tools/scripts/test/c.spec.ts: ${BASE_REF} does not have this file; add no file under tools/scripts`,
    ]);
  });

  it('[ZNS-05] a clone with no origin/main ref and a source that cannot be read are reported, not skipped (exceptional)', () => {
    const { root } = repositoryWith({ 'tools/scripts/a.ts': 'one\n' }, false);
    expect(addedScriptProblems(root)).toStrictEqual([
      `${BASE_REF} is not a ref that this clone holds`,
    ]);
    const workspace = workspaceWith({ 'domain/x/src/ok.ts': 'export const A = 1;\n' });
    mkdirSync(path.join(workspace, 'domain/x/src'), { recursive: true });
    symlinkSync(path.join(workspace, 'missing.ts'), path.join(workspace, 'domain/x/src/link.ts'));
    writeFileSync(path.join(workspace, 'domain/x/src/other.ts'), 'export const B = 2;\n');
    expect(toolScriptProblems(workspace)).toStrictEqual([
      'ze-factory/domain/x/src/link.ts: the file cannot be read',
    ]);
  });

  it('[ZNS-06] the runner config names the entry files that exist and the root script that exists (valid)', () => {
    const entries = [...commandOf('telemetryCheck'), ...commandOf('telemetrySetup')].filter(
      (word) => word.endsWith('.ts'),
    );
    expect(entries).toStrictEqual([
      'ze-factory/apps/cli/src/setup-otel-main.ts',
      'ze-factory/apps/cli/src/setup-otel-main.ts',
    ]);
    expect(entries.filter((entry) => !existsSync(path.join(REPOSITORY_ROOT, entry)))).toStrictEqual(
      [],
    );
    const scope = commandOf('redScope');
    expect(scope).toStrictEqual(['pnpm', '--silent', 'red-scope']);
    expect(rootScripts()).toContain(scope.at(-1));
  });

  it('[ZNS-08] the config names a list of closed folders that holds tools/scripts with the place to use (valid)', () => {
    const config = readJSON(CONFIG_FILE);
    const file = isRecord(config) ? config['closedFolders'] : undefined;
    const listed = readJSON(String(file));
    const folders = isRecord(listed) ? listed['folders'] : undefined;
    const entries = Array.isArray(folders) ? folders.filter(isRecord) : [];
    expect(entries.map((entry) => entry['folder'])).toStrictEqual(['tools/scripts/']);
    expect(entries.map((entry) => entry['instead']).join(' ')).toContain('packages/tools/');
  });

  it('[ZNS-10] [regression] no file of the doc sample group is at its old path under tools/scripts (invalid) @DL-580', () => {
    expect(
      DOC_SAMPLES_GROUP.filter((file) => existsSync(path.join(REPOSITORY_ROOT, file))),
    ).toStrictEqual([]);
  });

  it('[ZNS-4074-1] no file of the generated-paths group is at its old path under tools/scripts (invalid) @DL-580', () => {
    expect(
      GENERATED_PATHS_GROUP.filter((file) => existsSync(path.join(REPOSITORY_ROOT, file))),
    ).toStrictEqual([]);
  });

  it('[ZNS-07] no deleted file is back under tools/scripts (invalid) @DL-580', () => {
    expect(
      DELETED_FILES.filter((file) => existsSync(path.join(REPOSITORY_ROOT, file))),
    ).toStrictEqual([]);
  });

  it('[ZNS-08] no file of the changed-files group is at its old path under tools/scripts (invalid) @DL-580', () => {
    expect(
      CHANGED_FILES_GROUP.filter((file) => existsSync(path.join(REPOSITORY_ROOT, file))),
    ).toStrictEqual([]);
  });

  it('[ZNS-09] no file of the pr-size group is at its old path under tools/scripts (invalid) @DL-580', () => {
    expect(
      PR_SIZE_GROUP.filter((file) => existsSync(path.join(REPOSITORY_ROOT, file))),
    ).toStrictEqual([]);
  });

  it('[ZNS-11] no file of the lint-rules group is at its old path under tools/scripts (invalid) @DL-580', () => {
    expect(
      LINT_RULES_GROUP.filter((file) => existsSync(path.join(REPOSITORY_ROOT, file))),
    ).toStrictEqual([]);
  });
});
