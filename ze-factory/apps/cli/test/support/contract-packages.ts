import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { settleSync } from '@better-effect/kernel';
import type { HarnessFactory } from '@better-effect/zf-harness-contract/internal/contract.ts';
import { probeHost } from '@better-effect/zf-registry';

export interface PackageEntry {
  readonly name: string;
  readonly factory: HarnessFactory;
}

const CONTRACT_SPEC = '-contract.spec.ts';
const KIT_CALL = 'harnessContractCases(';

function foldersOf(root: string): readonly string[] {
  return existsSync(root)
    ? readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
        .map((entry) => entry.name)
        .toSorted()
    : [];
}

function specGaps(root: string, folder: string): readonly string[] {
  const testFolder = path.join(root, folder, 'test');
  const specs = existsSync(testFolder)
    ? readdirSync(testFolder).filter((name) => name.endsWith(CONTRACT_SPEC))
    : [];
  if (specs.length === 0) return [`harnesses/${folder}: no test/*-contract.spec.ts`];
  return specs.flatMap((name) =>
    readFileSync(path.join(testFolder, name), 'utf8').includes(KIT_CALL)
      ? []
      : [`harnesses/${folder}/test/${name}: does not call harnessContractCases`],
  );
}

function idOf(entry: PackageEntry): { readonly id: string } | { readonly gap: string } {
  const built = settleSync(() => entry.factory(probeHost()));
  if (built.kind === 'ok') return { id: built.value.id };
  const { defect } = built;
  return {
    gap: `${entry.name}: the factory throws when it is built: ${defect instanceof Error ? defect.message : String(defect)}`,
  };
}

export function contractGaps(root: string, entries: readonly PackageEntry[]): readonly string[] {
  const built = entries.map((entry) => ({ entry, found: idOf(entry) }));
  const gaps = built.flatMap(({ found }) => ('gap' in found ? [found.gap] : []));
  const ids = built.flatMap(({ found }) => ('id' in found ? [found.id] : []));
  const folders = foldersOf(root);
  const unregistered = folders
    .filter((folder) => !ids.includes(folder))
    .map((folder) => `harnesses/${folder}: no factory of the registry builds this id`);
  const missing = built.flatMap(({ entry, found }) =>
    'id' in found && !folders.includes(found.id)
      ? [`${entry.name}: no package folder harnesses/${found.id}`]
      : [],
  );
  return [
    ...gaps,
    ...unregistered,
    ...missing,
    ...folders.flatMap((folder) => specGaps(root, folder)),
  ];
}
