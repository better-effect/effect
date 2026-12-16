import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { RepoScopes } from './scope-names.ts';
import { gitSync } from '../airlocks/git.ts';

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');

const WORKSPACE_FILE = 'pnpm-workspace.yaml';
const PACKAGES_FOLDER = 'packages';
const MANIFEST = 'package.json';
const WORKSPACE_ENTRY = /^\s*-\s*['"]?([^'"\s]+)['"]?\s*$/;

const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['node_modules']);

function isFolderName(name: string): boolean {
  return name !== '' && !name.startsWith('.') && !SKIPPED_FOLDERS.has(name);
}

function trackedFolders(root: string): readonly string[] {
  const listed = gitSync(root, ['ls-files', '-z']);
  if (listed.kind === 'ok') {
    return listed.value
      .split('\0')
      .filter((file) => file.includes('/'))
      .map((file) => file.split('/')[0] ?? '');
  }
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function workspaceGlobs(root: string): readonly string[] {
  const lines = readFileSync(path.join(root, WORKSPACE_FILE), 'utf8').split('\n');
  const start = lines.findIndex((line) => line.trim() === 'packages:');
  const globs: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const found = WORKSPACE_ENTRY.exec(line);
    if (found?.[1] === undefined) break;
    globs.push(found[1]);
  }
  return globs;
}

export function topLevelFolders(root: string): readonly string[] {
  const firsts = workspaceGlobs(root).map((glob) => glob.split('/')[0] ?? glob);
  const folders = [...firsts, ...trackedFolders(root)].filter(isFolderName);
  return Object.freeze([...new Set(folders)].toSorted());
}

const ANY_FOLDER = '*';

const ROOT_LOCATION_FILES: readonly string[] = Object.freeze([
  'AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
  'nx.json',
  'pnpm-workspace.yaml',
]);

function holdsManifest(folder: string): boolean {
  return readdirSync(folder).includes(MANIFEST);
}

function packagesOfGlob(root: string, glob: string): readonly string[] {
  const segments = glob.split('/');
  if (segments.at(-1) !== ANY_FOLDER) {
    return holdsManifest(path.join(root, glob)) ? [glob] : [];
  }
  const parent = segments.slice(0, -1).join('/');
  return readdirSync(path.join(root, parent), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isFolderName(entry.name))
    .map((entry) => `${parent}/${entry.name}`)
    .filter((folder) => holdsManifest(path.join(root, folder)));
}

export function workspacePackages(root: string): readonly string[] {
  const globs = workspaceGlobs(root).filter((glob) => glob.split('/')[0] === PACKAGES_FOLDER);
  return Object.freeze(
    [...new Set(globs.flatMap((glob) => packagesOfGlob(root, glob)))].toSorted(),
  );
}

export function rootFiles(root: string): readonly string[] {
  const present = new Set(readdirSync(root));
  return Object.freeze(ROOT_LOCATION_FILES.filter((file) => present.has(file)));
}

const RENAME_DEBT: readonly string[] = Object.freeze([
  'packages/cache/test/counts.spec.ts',
  'packages/cache/test/options-read-once.spec.ts',
  'packages/cli/src/bench/runtime.ts',
  'packages/cli/src/bench/tests-read.ts',
  'packages/cli/src/bench/tests.ts',
  'packages/cli/src/check/lockfile-reader.ts',
  'packages/cli/src/check/lockfile.ts',
  'packages/cli/src/check/package-json.ts',
  'packages/cli/src/deps-types.ts',
  'packages/cli/src/deps.ts',
  'packages/cli/src/generate.ts',
  'packages/cli/src/init/detect.ts',
  'packages/cli/src/init/overrides.ts',
  'packages/cli/src/polish.ts',
  'packages/cli/src/preflight.ts',
  'packages/cli/src/project.ts',
  'packages/cli/src/report.ts',
  'packages/cli/src/templates/sql.ts',
  'packages/cli/src/tidy.ts',
  'packages/cli/src/types.ts',
  'packages/cli/src/upgrade/portable.ts',
  'packages/cli/test/check-child-check.spec.ts',
  'packages/cli/test/check-ck12.spec.ts',
  'packages/cli/test/check-fix-agent-companions.spec.ts',
  'packages/cli/test/codemod-report-run-provide-outcome.spec.ts',
  'packages/cli/test/codemod-report-shield.spec.ts',
  'packages/cli/test/codemod-report-throwing-check.spec.ts',
  'packages/cli/test/complexity-characterization.spec.ts',
  'packages/cli/test/compose.spec.ts',
  'packages/cli/test/deps.spec.ts',
  'packages/cli/test/generate.spec.ts',
  'packages/cli/test/no-clones.spec.ts',
  'packages/cli/test/nx-inputs.spec.ts',
  'packages/cli/test/polish-upgrade.spec.ts',
  'packages/cli/test/preflight.spec.ts',
  'packages/cli/test/project.spec.ts',
  'packages/cli/test/support/json-read.ts',
  'packages/cli/test/support/project.ts',
  'packages/cli/test/support/templates-sql-cases.ts',
  'packages/cli/test/support/templates-sql-derived-cases.ts',
  'packages/cli/test/support/templates-sql-fixture.ts',
  'packages/cli/test/support/upgrade-format.ts',
  'packages/cli/test/templates-sql-classification.spec.ts',
  'packages/cli/test/upgrade-format-after-repair.spec.ts',
  'packages/cli/test/upgrade-format-failed-run.spec.ts',
  'packages/cli/test/upgrade-portable-report.spec.ts',
  'packages/cli/test/upgrade-report-generated-and-repair-note.spec.ts',
  'packages/cli/test/upgrade-report-repair-coverage.spec.ts',
  'packages/cli/test/upgrade-report-spans-note.spec.ts',
  'packages/cli/test/upgrade-tooling-cleanup-edge.spec.ts',
  'packages/cli/test/upgrade.spec.ts',
  'packages/core/test/index-examples-failures.spec.ts',
  'packages/core/test/index.spec.ts',
  'packages/core/test/run-hook-edges.spec.ts',
  'packages/core/test/run-hook.spec.ts',
  'packages/core/test/support/run-hook.ts',
  'packages/kernel/src/named-error.ts',
  'packages/kernel/test/airlock-reuse.spec.ts',
  'packages/kernel/test/op-context.spec.ts',
  'packages/kernel/test/support/files.ts',
  'packages/lint/src/airlocks/project-files.ts',
  'packages/lint/src/catalogue/generate.ts',
  'packages/lint/src/compiler-flags.ts',
  'packages/lint/src/kit/airlock-border.ts',
  'packages/lint/src/kit/namespace-visibility.ts',
  'packages/lint/src/mapping.ts',
  'packages/lint/src/presets.ts',
  'packages/lint/src/repo/host-ids.ts',
  'packages/lint/src/repo/repo-configs.ts',
  'packages/lint/src/rules/kernel-boundary.ts',
  'packages/lint/src/rules/migrate-concurrency/fork.ts',
  'packages/lint/src/rules/migrate-imports.ts',
  'packages/lint/src/rules/migrate-imports/scan.ts',
  'packages/lint/src/rules/migrate-resources/body.ts',
  'packages/lint/src/rules/migrate-tagged-error.ts',
  'packages/lint/src/rules/no-comments/doc-shape.ts',
  'packages/lint/src/rules/no-comments/links.ts',
  'packages/lint/src/rules/no-instanceof-failure/classes.ts',
  'packages/lint/src/rules/no-result-in-factory.ts',
  'packages/lint/src/rules/no-undeclared-use.ts',
  'packages/lint/src/rules/see-link-resolves/judge.ts',
  'packages/lint/test/borrowed-preset-agreement.spec.ts',
  'packages/lint/test/borrowed-typescript-rules.spec.ts',
  'packages/lint/test/catalogue-define-row.spec.ts',
  'packages/lint/test/catalogue.spec.ts',
  'packages/lint/test/compat/table.spec.ts',
  'packages/lint/test/eval-ban-presets.spec.ts',
  'packages/lint/test/fixtures/typed/core-shim.d.ts',
  'packages/lint/test/internal-entry.spec.ts',
  'packages/lint/test/no-clones-src.spec.ts',
  'packages/lint/test/presets-oxlint.spec.ts',
  'packages/lint/test/presets.spec.ts',
  'packages/lint/test/rule-renames.spec.ts',
  'packages/lint/test/rules/migrate-resources-scoped.spec.ts',
  'packages/lint/test/rules/no-nested-run.spec.ts',
  'packages/lint/test/strict-type-assertion.spec.ts',
  'packages/lint/test/support/clone-pairs.ts',
  'packages/lint/test/support/effective-rules.ts',
  'packages/lint/test/support/preset-members.ts',
  'packages/lint/test/support/preset-rows.ts',
  'packages/lint/test/typed-rslint.spec.ts',
  'packages/lint/test/typetest-plugin-types.ts',
  'packages/schedule/test/typetest-retry-on-error-rename.ts',
  'packages/schema/test/sync-doors.spec.ts',
  'packages/tools/behaviour-coverage/src/behaviour-coverage.ts',
  'packages/tools/behaviour-coverage/src/files.ts',
  'packages/tools/behaviour-coverage/src/ledger.ts',
  'packages/tools/behaviour-coverage/src/ratchet.ts',
  'packages/tools/check-boundaries/src/check-boundaries.ts',
  'packages/tools/dependencies-migration/src/tracker.ts',
  'packages/tools/global-changes/src/airlocks/global-changes-io.ts',
  'packages/tools/global-changes/src/global-changes-probe.ts',
  'packages/tools/global-changes/src/global-changes.ts',
  'packages/tools/io/src/airlocks/io.ts',
  'packages/tools/lint-parity/src/airlocks/lint-parity-io.ts',
  'packages/tools/lint-parity/src/hosts.ts',
  'packages/tools/lint-parity/src/model.ts',
  'packages/tools/package-check/src/package-check-private.ts',
  'packages/tools/package-check/src/package-check.ts',
  'packages/tools/release-version/src/manifests.ts',
  'packages/wire/test/support/typed-failures.ts',
  'tools/lint-fixtures/test/node-rules-config.spec.ts',
  'tools/lint-fixtures/violations/preserve-caught-error.ts',
  'tools/lint-local/no-module-state.ts',
  'tools/scripts/airlocks/github-io.ts',
  'tools/scripts/airlocks/lint-rule-rows-io.ts',
  'tools/scripts/airlocks/script-io.ts',
  'tools/scripts/api-report-settings.ts',
  'tools/scripts/api-report.ts',
  'tools/scripts/check-lint-rule-rows.ts',
  'tools/scripts/check-red-scope.ts',
  'tools/scripts/check-test-ids.ts',
  'tools/scripts/doc-pages-render.ts',
  'tools/scripts/frozen-diff.ts',
  'tools/scripts/generated-paths.ts',
  'tools/scripts/lint-api-model.ts',
  'tools/scripts/lint-rule-rows.ts',
  'tools/scripts/llms.ts',
  'tools/scripts/new-package-templates.ts',
  'tools/scripts/queue-verdict.ts',
  'tools/scripts/red-scope-plan.ts',
  'tools/scripts/render-rules-page.ts',
  'tools/scripts/runtime-entries.ts',
  'tools/scripts/test-id-harness.ts',
  'tools/scripts/test-id-map.ts',
  'tools/scripts/test/banned-words.spec.ts',
  'tools/scripts/test/check-boundaries-kernel.spec.ts',
  'tools/scripts/test/check-boundaries-package.spec.ts',
  'tools/scripts/test/check-built-globals.spec.ts',
  'tools/scripts/test/check-lint-rule-rows.spec.ts',
  'tools/scripts/test/check-tests-frozen.spec.ts',
  'tools/scripts/test/datagram-socket-recipe.spec.ts',
  'tools/scripts/test/dependencies-migration.spec.ts',
  'tools/scripts/test/dns-recipe.spec.ts',
  'tools/scripts/test/husky-hooks.spec.ts',
  'tools/scripts/test/jscpd-gate.spec.ts',
  'tools/scripts/test/kit-reexports.spec.ts',
  'tools/scripts/test/lint-api-node-types.spec.ts',
  'tools/scripts/test/lint-config/root-coverage.spec.ts',
  'tools/scripts/test/lint-parity-airlocks.spec.ts',
  'tools/scripts/test/lint-parity.spec.ts',
  'tools/scripts/test/lint-tools.spec.ts',
  'tools/scripts/test/llms.spec.ts',
  'tools/scripts/test/lowered-using.spec.ts',
  'tools/scripts/test/ci-workflow-verdict.spec.ts',
  'tools/scripts/test/migration-guide.spec.ts',
  'tools/scripts/test/no-guard-copy.spec.ts',
  'tools/scripts/test/no-module-state.spec.ts',
  'tools/scripts/test/nx-inputs.spec.ts',
  'tools/scripts/test/queue-verdict.spec.ts',
  'tools/scripts/test/red-scope-plan.spec.ts',
  'tools/scripts/test/runtime-entries.spec.ts',
  'tools/scripts/test/script-io-airlocks.spec.ts',
  'tools/scripts/test/size-check.spec.ts',
  'tools/scripts/test/support/lint-api-root.ts',
  'tools/scripts/test/support/lint-api-spec-helpers.ts',
  'tools/scripts/test/support/no-stubs-fixtures.ts',
  'tools/scripts/test/support/vocabulary-check.ts',
  'tools/scripts/test/sync-package.spec.ts',
  'tools/scripts/test/tested-reuse.spec.ts',
  'tools/scripts/test/tools-test-groups.spec.ts',
  'tools/scripts/test/typescript-pins.spec.ts',
  'tools/scripts/test/vocabulary-check-places.spec.ts',
  'tools/scripts/vocabulary-model.ts',
  'tools/scripts/vocabulary-parse.ts',
]);

export function repoScopes(root: string): RepoScopes {
  return Object.freeze({
    ts: ['**/*.ts'],
    code: ['packages/**/*.ts', 'tools/**/*.ts'],
    src: ['packages/*/src/**/*.ts'],
    'tool-package-src': ['packages/tools/*/src/**/*.ts', 'packages/ai-sdlc/tools/*/src/**/*.ts'],
    'ai-sdlc-tool-files': ['packages/ai-sdlc/tools/**/*.ts'],
    'published-package-fixture': ['tools/lint-fixtures/violations/published-package/src/**/*.ts'],
    'console-call-fixture': ['tools/lint-fixtures/violations/console-call.ts'],
    'tooling-packages': [
      'packages/cli/**',
      'packages/lint/**',
      'packages/tools/**',
      'packages/ai-sdlc/tools/**',
    ],
    lib: ['packages/core/src/**/*.ts', 'packages/kernel/src/**/*.ts'],
    kernel: ['packages/kernel/**'],
    'throw-fixtures': [
      'tools/fixtures/**',
      'tools/lint-fixtures/**',
      'packages/*/test/fixtures/**',
    ],
    tools: ['tools/**/*.ts'],
    test: ['**/test/**', '**/*.spec.ts'],
    'spec-files': ['packages/*/test/**', 'tools/**/test/**', '**/*.spec.ts'],
    'strict-equal-specs': ['packages/core/test/**'],
    'unreachable-spec': ['packages/core/test/unreachable.spec.ts'],
    'name-class-exempt': ['packages/cli/src/**', 'tools/scripts/**'],
    'config-files': ['**/*.config.ts', 'packages/lint/src/index.ts', 'tools/lint-local/plugin.ts'],
    'tool-scripts': ['tools/scripts/**/*.ts'],
    'tool-script-tests': ['tools/scripts/test/**'],
    'strict-boolean-scope': [
      'packages/**/*.ts',
      'tools/scripts/**/*.ts',
      'tools/lint-local/**/*.ts',
      'tools/lint-fixtures/test/**/*.ts',
      'tools/lint-fixtures/clean/**/*.ts',
      'tools/lint-fixtures/violations/**/*.ts',
      'tools/rstest.config.ts',
    ],
    'param-names-debt': ['packages/wire/test/support/async.ts'],
    'prefer-for-of-debt': ['packages/lint/src/rules/no-weakmap-side-table.ts'],
    'probe-files': ['packages/tools/global-changes/src/global-changes-probe.ts'],
    'pinned-sync-files': [
      'packages/kernel/src/fake-clock.ts',
      'packages/kernel/src/internal/invoke.ts',
      'packages/kernel/test/fake-clock.spec.ts',
      'packages/test/test/fake-clock.spec.ts',
      'packages/core/test/transform.spec.ts',
    ],
    'method-signature-debt': ['packages/kernel/src/fake-clock.ts', 'packages/kernel/src/types.ts'],
    'rename-debt': RENAME_DEBT,
    'package-src': workspacePackages(root).map((folder) => `${folder}/src/**/*.ts`),
    'kernel-folder': ['packages/kernel'],
    'tools-border': ['tools/scripts/airlocks'],
    'named-error-modules': ['@better-effect/kernel', 'packages/kernel/src/named-error'],
    'airlock-modules': [
      'packages/core/src/airlock',
      'packages/kernel/src/airlock',
      'packages/kernel/src/airlock-sync',
      'packages/core/src/index',
    ],
    'unwrap-modules': ['packages/core/src/result', 'packages/core/src/index'],
    'top-level-folders': topLevelFolders(root),
    'root-files': rootFiles(root),
    'sync-rule-reads': ['packages/lint/src/rules/no-wire-deps.ts'],
  });
}

export const SCOPES: RepoScopes = repoScopes(REPO_ROOT);
