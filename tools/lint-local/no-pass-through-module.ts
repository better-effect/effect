import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { CreateOnceRule, ESTree } from '@oxlint/plugins';
import { isRecord } from '@better-effect/kernel/guards';

const MANIFEST = 'package.json';
const INDEX_FILE = 'index.ts';

interface PassThrough {
  readonly node: ESTree.Node;
  readonly module: string;
}

function passThroughsOf(body: ESTree.Program['body']): readonly PassThrough[] {
  return body.flatMap((statement) =>
    statement.type === 'ExportNamedDeclaration' &&
    statement.source !== null &&
    statement.specifiers.length > 0
      ? [{ node: statement, module: statement.source.value }]
      : [],
  );
}

function packageFolderOf(file: string): string | undefined {
  let folder = path.dirname(file);
  while (!existsSync(path.join(folder, MANIFEST))) {
    const parent = path.dirname(folder);
    if (parent === folder) return undefined;
    folder = parent;
  }
  return folder;
}

function targetsOf(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(targetsOf);
  return isRecord(value) ? Object.values(value).flatMap(targetsOf) : [];
}

function entriesOf(folder: string): ReadonlySet<string> {
  const manifest: unknown = JSON.parse(readFileSync(path.join(folder, MANIFEST), 'utf8'));
  const named = isRecord(manifest) ? [manifest['exports'], manifest['main']] : [];
  return new Set(targetsOf(named).map((target) => path.resolve(folder, target)));
}

export const noPassThroughModule: CreateOnceRule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow a re-export in a file that is no entry of its package',
    },
    schema: [],
    messages: {
      passThrough: 'This line only passes names on: delete it and import them from "{{module}}"',
      onlyPassesThrough:
        'This file only passes names on: delete the file and import each name from the file that declares it',
    },
  },
  createOnce(context) {
    const entriesByFolder = new Map<string, ReadonlySet<string>>();

    function isEntry(file: string): boolean {
      if (path.basename(file) === INDEX_FILE) return true;
      const folder = packageFolderOf(file);
      if (folder === undefined) return false;
      const entries = entriesByFolder.get(folder) ?? entriesOf(folder);
      entriesByFolder.set(folder, entries);
      return entries.has(file);
    }

    return {
      Program(program): void {
        const found = passThroughsOf(program.body);
        const [first] = found;
        if (first === undefined || isEntry(path.resolve(context.cwd, context.filename))) return;
        if (found.length === program.body.length) {
          context.report({ node: first.node, messageId: 'onlyPassesThrough' });
          return;
        }
        for (const { node, module } of found) {
          context.report({ node, messageId: 'passThrough', data: { module } });
        }
      },
    };
  },
};
