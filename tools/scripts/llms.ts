import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { argv } from 'node:process';
import { NamedError, panic, settleSync } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import { compareText, entryOf } from './llms-static.ts';
import type { Context } from './llms-static.ts';
import {
  DEFAULT_NAME,
  DEFAULT_OUT_DIR,
  EXIT_ERROR,
  EXIT_OK,
  LLMS_FILE,
  LLMS_SUMMARY,
  LLMS_TITLE,
  MANIFEST_FILE,
  MANIFEST_FORMAT,
  MIGRATION_GUIDE,
  RELEASE_VERSION,
  USAGE,
} from './llms-model.ts';
import type { ApiManifest, ManifestEntry, ManifestExport, ManifestPackage } from './llms-model.ts';

import { publicEntries, readPublicApi } from '@better-effect/tools-lint-api';
import type { ApiEntry } from '@better-effect/tools-lint-api';
import { errorMessage, isRecord, outcomeMessage } from '@better-effect/kernel/guards';

export {
  DEFAULT_NAME,
  DEFAULT_OUT_DIR,
  EXIT_ERROR,
  EXIT_OK,
  LLMS_FILE,
  LLMS_SUMMARY,
  LLMS_TITLE,
  MANIFEST_FILE,
  MANIFEST_FORMAT,
  MIGRATION_GUIDE,
  RELEASE_VERSION,
  USAGE,
  WRITE_TRAPS,
} from './llms-model.ts';
export type {
  ApiManifest,
  ExportKind,
  ManifestEntry,
  ManifestExport,
  ManifestPackage,
} from './llms-model.ts';

export class ManifestError extends NamedError('ManifestError')<{ readonly message: string }> {}
function readManifestJson(root: string, entry: ApiEntry): Readonly<Record<string, unknown>> {
  const packages = path.join(root, 'packages');
  const [folder = ''] = path.relative(packages, entry.file).split(path.sep);
  const parsed: unknown = JSON.parse(
    readFileSync(path.join(packages, folder, 'package.json'), 'utf8'),
  );
  return isRecord(parsed) ? parsed : {};
}

function versionOf(name: string, manifest: Readonly<Record<string, unknown>>): string {
  const version = manifest['version'];
  if (typeof version === 'string' && RELEASE_VERSION.test(version)) return version;
  const found = version === undefined ? 'none' : JSON.stringify(version);
  return panic(
    new ManifestError({
      message: `${name}: package.json has no valid release version (found ${found}); write MAJOR.MINOR.PATCH with an optional -prerelease, for example 0.1.0-alpha.3`,
    }),
  );
}

function releaseOf(packages: readonly ManifestPackage[]): string {
  const [first] = packages;
  const versions = new Set(packages.map((found) => found.version));
  if (first === undefined || versions.size === 1) return first?.version ?? '';
  const listed = packages.map((found) => `${found.name} ${found.version}`).join(', ');
  return panic(
    new ManifestError({
      message: `published packages have different versions: ${listed}; one release has one version (Q93.2)`,
    }),
  );
}

function packageOf(
  root: string,
  context: Context,
  name: string,
  entries: readonly ApiEntry[],
): ManifestPackage {
  const [first] = entries;
  const manifest = first === undefined ? {} : readManifestJson(root, first);
  const description = manifest['description'];
  return {
    name,
    version: versionOf(name, manifest),
    description: typeof description === 'string' ? description : '',
    entries: entries
      .map((entry) => entryOf(context, entry))
      .toSorted((left, right) => compareText(left.subpath, right.subpath)),
  };
}

function apiFailure(result: Result<unknown, { readonly message: string }>): never {
  return panic(new ManifestError({ message: outcomeMessage(result) }));
}

export function buildManifest(root: string): ApiManifest {
  const found = publicEntries(root);
  if (found.kind !== 'ok') return apiFailure(found);
  const entries = found.value;
  const api = readPublicApi(root, entries);
  if (api.kind !== 'ok') return apiFailure(api);
  const { program } = api.value;
  const context: Context = { program, checker: program.getTypeChecker(), active: new Set() };
  const byPackage = Map.groupBy(entries, (entry) => entry.packageName);
  const packages = [...byPackage]
    .toSorted(([left], [right]) => compareText(left, right))
    .map(([name, owned]) => packageOf(root, context, name, owned));
  return { format: MANIFEST_FORMAT, release: releaseOf(packages), packages };
}

function importPath(name: string, subpath: string): string {
  return `${name}${subpath.slice(1)}`;
}

function exportLine(name: string, entry: ManifestEntry, item: ManifestExport): string {
  const origin = entry.subpath === '.' ? '' : `, from \`${importPath(name, entry.subpath)}\``;
  const summary = item.summary === '' ? '' : `: ${item.summary}`;
  return `- \`${item.name}\` (${item.kind}${origin})${summary}`;
}

function packageBlock(found: ManifestPackage): string {
  const head =
    found.description === '' ? `**${found.name}**` : `**${found.name}**: ${found.description}`;
  const lines = found.entries.flatMap((entry) =>
    entry.exports.map((item) => exportLine(found.name, entry, item)),
  );
  return lines.length === 0 ? head : `${head}\n\n${lines.join('\n')}`;
}

export function renderLlms(manifest: ApiManifest): string {
  const blocks = [
    `# ${LLMS_TITLE}`,
    `> ${LLMS_SUMMARY} Release ${manifest.release}.`,
    `Every package is published under \`@better-effect/*\` and shares one version. \`${MANIFEST_FILE}\` next to this file lists every export as JSON, with the value of each constant.`,
    ...manifest.packages.map((found) => packageBlock(found)),
    `## Optional\n\n- [Migrating from Effect](${path.basename(MIGRATION_GUIDE)}): the upgrade and check commands, their exit codes and the migrate-from-effect rules`,
  ];
  return `${blocks.join('\n\n')}\n`;
}

function parseOut(args: readonly string[]): string | undefined {
  const [flag, value, ...rest] = args;
  if (flag === undefined) return undefined;
  if (flag !== '--out') {
    return panic(new ManifestError({ message: `llms: unknown argument ${flag}; usage: ${USAGE}` }));
  }
  if (value === undefined || rest.length > 0) {
    return panic(
      new ManifestError({ message: `llms: --out takes one directory; usage: ${USAGE}` }),
    );
  }
  return value;
}

function defaultNotes(manifest: ApiManifest): readonly string[] {
  return manifest.packages
    .flatMap((found) =>
      found.entries.flatMap((entry) =>
        entry.exports
          .filter((item) => item.computed === true && DEFAULT_NAME.test(item.name))
          .map((item) => `${found.name} ${item.name}`),
      ),
    )
    .toSorted(compareText)
    .map((named) => `note: ${named} has no static value; the manifest marks it computed`);
}

function readGuide(root: string): Buffer {
  const read = settleSync(() => readFileSync(path.join(root, MIGRATION_GUIDE)));
  return read.kind === 'ok'
    ? read.value
    : panic(new ManifestError({ message: `${MIGRATION_GUIDE} not found: llms.txt links to it` }));
}

function generate(args: readonly string[], root: string): void {
  const out = parseOut(args);
  const manifest = buildManifest(root);
  const guide = readGuide(root);
  const folder = path.join(
    out === undefined ? path.join(root, DEFAULT_OUT_DIR) : path.resolve(out),
    manifest.release,
  );
  mkdirSync(folder, { recursive: true });
  const files: readonly (readonly [string, string | Buffer])[] = [
    [MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`],
    [LLMS_FILE, renderLlms(manifest)],
    [path.basename(MIGRATION_GUIDE), guide],
  ];
  for (const [file, content] of files) {
    writeFileSync(path.join(folder, file), content);
    console.log(path.join(folder, file));
  }
  for (const note of defaultNotes(manifest)) console.log(note);
}

export function main(args: readonly string[], options?: { readonly root?: string }): number {
  const settled = settleSync(() => {
    generate(args, options?.root ?? process.cwd());
  });
  if (settled.kind === 'ok') return EXIT_OK;
  console.error(errorMessage(settled.defect));
  return EXIT_ERROR;
}

if (argv[1] === import.meta.filename) {
  process.exitCode = main(argv.slice(2));
}
