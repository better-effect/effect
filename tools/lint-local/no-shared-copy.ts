import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { CreateOnceRule } from '@oxlint/plugins';
import tseslint from 'typescript-eslint';
import { STATIC_SCOPES } from '../config/lint/scopes.ts';
import {
  isTypeGuard,
  localName,
  MODULE_ALIASES,
  moduleExports,
  moduleFunctions,
  shapeReader,
  takesUnknown,
  tokensOf,
} from './function-shape.ts';
import type { ModuleFunction, NameAliases, SourceModule } from './function-shape.ts';
import { isNode } from './module-state-syntax.ts';
import { isGuardCopy } from './no-guard-copy.ts';
import { SHARED_HELPERS } from './shared-helpers.ts';
import type { SharedHelperEntry } from './shared-helpers.ts';

export const MIN_HELPER_TOKENS = 12;

export const GUARD_COPY_FILES: readonly string[] = Object.freeze([
  ...STATIC_SCOPES.src,
  ...STATIC_SCOPES['tool-package-src'],
  ...STATIC_SCOPES['tool-scripts'],
  ...STATIC_SCOPES.test,
]);

export interface SharedHelper {
  readonly entry: SharedHelperEntry;
  readonly shape: string;
  readonly guardsUnknown: boolean;
}

export interface SharedHelpers {
  readonly helpers: readonly SharedHelper[];
  readonly aliases: NameAliases;
}

export type ReadHome = (home: string) => string;

interface ModuleScopeParser {
  readonly parseForESLint: (
    text: string,
    options: { readonly sourceType: 'module'; readonly filePath: string },
  ) => { readonly ast: unknown; readonly scopeManager: unknown };
}

const HOME_PARSER: ModuleScopeParser = tseslint.parser;

function globPattern(glob: string): RegExp {
  const recursive = glob.endsWith('**') ? `${glob}/*` : glob;
  const source = recursive
    .replaceAll('.', String.raw`\.`)
    .split('**/')
    .map((part) => part.replaceAll('*', '[^/]*'))
    .join('(?:.*/)?');
  return new RegExp(`^${source}$`, 'u');
}

const GUARD_COPY_PATTERNS: readonly RegExp[] = Object.freeze(GUARD_COPY_FILES.map(globPattern));

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../..');

const readFromRepository: ReadHome = (home) =>
  readFileSync(path.join(REPOSITORY_ROOT, home), 'utf8');

function parsedHome(home: string, text: string): SourceModule {
  const parsed = HOME_PARSER.parseForESLint(text, { sourceType: 'module', filePath: home });
  return { file: home, program: parsed.ast, scopeManager: parsed.scopeManager };
}

function aliasesOf(
  entries: readonly SharedHelperEntry[],
  modules: readonly SourceModule[],
): NameAliases {
  const exported = new Map(modules.map(({ file, program }) => [file, moduleExports(program)]));
  return new Map(
    entries.flatMap(({ home, importPath }) => {
      const own = exported.get(home) ?? new Map<string, string>();
      return [...own].flatMap(([name, local]) =>
        [importPath, MODULE_ALIASES.get(home) ?? home].map((from): [string, string] => [
          `${from}#${name}`,
          localName(home, local, own),
        ]),
      );
    }),
  );
}

function helpersOfHome(
  module: SourceModule,
  entries: readonly SharedHelperEntry[],
  aliases: NameAliases,
): readonly SharedHelper[] {
  const shape = shapeReader(module, aliases);
  const functions = moduleFunctions(module.program);
  const exported = moduleExports(module.program);
  const own = entries.filter((entry) => entry.home === module.file);
  return own.flatMap((entry) => {
    const local = exported.get(entry.name);
    const found = functions.find(({ name }) => name['name'] === local);
    if (found === undefined || tokensOf(found.node, module.program) < MIN_HELPER_TOKENS) return [];
    const guardsUnknown = isTypeGuard(found.node) && takesUnknown(found.node);
    return [{ entry, shape: shape(found), guardsUnknown }];
  });
}

export const sharedHelpersFrom = (
  entries: readonly SharedHelperEntry[],
  readHome: ReadHome,
): SharedHelpers => {
  const modules = [...new Set(entries.map(({ home }) => home))].map((home) =>
    parsedHome(home, readHome(home)),
  );
  const aliases = aliasesOf(entries, modules);
  const helpers = modules.flatMap((module) => helpersOfHome(module, entries, aliases));
  return { helpers, aliases };
};

function usableIn(file: string, helpers: readonly SharedHelper[]): readonly SharedHelper[] {
  return helpers.filter(
    ({ entry }) => entry.home !== file && entry.folders.some((folder) => file.startsWith(folder)),
  );
}

function isReportedByGuardRule(file: string, { node }: ModuleFunction): boolean {
  return (
    isNode(node) && isGuardCopy(node) && GUARD_COPY_PATTERNS.some((pattern) => pattern.test(file))
  );
}

function helperFor(
  module: SourceModule,
  found: ModuleFunction,
  shape: string,
  helpers: readonly SharedHelper[],
): SharedHelper | undefined {
  const helper = helpers.find(
    (candidate) =>
      candidate.shape === shape && (!candidate.guardsUnknown || takesUnknown(found.node)),
  );
  const isSilent =
    helper === undefined ||
    tokensOf(found.node, module.program) < MIN_HELPER_TOKENS ||
    isReportedByGuardRule(module.file, found);
  return isSilent ? undefined : helper;
}

export const createNoSharedCopy = (load: () => SharedHelpers): CreateOnceRule => ({
  meta: {
    type: 'problem',
    docs: { description: 'Disallow a local function whose body equals a shared helper' },
    schema: [],
    messages: {
      sharedCopy:
        '`{{name}}` has the same body as the shared `{{helper}}`. Delete it and import `{{helper}}` from `{{importPath}}`',
    },
  },
  createOnce(context) {
    let loaded: SharedHelpers | undefined;
    return {
      Program(program): void {
        loaded ??= load();
        const file = path
          .relative(context.cwd, path.resolve(context.cwd, context.filename))
          .replaceAll('\\', '/');
        const usable = usableIn(file, loaded.helpers);
        if (usable.length === 0) return;
        const module = { file, program, scopeManager: context.sourceCode.scopeManager };
        const shape = shapeReader(module, loaded.aliases);
        for (const found of moduleFunctions(program)) {
          const helper = helperFor(module, found, shape(found), usable);
          if (helper === undefined || !isNode(found.name)) continue;
          const { name: helperName, importPath } = helper.entry;
          const { name } = found.name;
          context.report({
            node: found.name,
            messageId: 'sharedCopy',
            data: { name: String(name), helper: helperName, importPath },
          });
        }
      },
    };
  },
});

export const noSharedCopy: CreateOnceRule = createNoSharedCopy(() =>
  sharedHelpersFrom(SHARED_HELPERS, readFromRepository),
);
