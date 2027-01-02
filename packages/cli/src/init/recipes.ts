import { causeOf, op, settle } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { linkAirlockLibrary } from '../airlock-library.ts';
import { writeTemplates } from '../generate.ts';
import type { Ports } from '../ports.ts';
import type { GeneratedFile, GeneratedModuleId, ProjectInfo } from '../types.ts';
import { dependencyNames } from './detect.ts';
import type { AirlockPlacement } from './placement.ts';

export const RECIPE_LIBRARIES: Readonly<Record<string, GeneratedModuleId>> = Object.freeze({
  pg: 'airlocks/pg.ts',
  mysql2: 'airlocks/mysql.ts',
  'better-sqlite3': 'airlocks/sqlite.ts',
  '@libsql/client': 'airlocks/sqlite.ts',
  kysely: 'airlocks/kysely.ts',
  'drizzle-orm': 'airlocks/drizzle.ts',
});

export interface RecipeMatch {
  readonly module: GeneratedModuleId;
  readonly libraries: readonly string[];
}

export interface RecipeResult {
  readonly airlocks: readonly GeneratedFile[];
  readonly changedFiles: readonly string[];
  readonly lines: readonly string[];
  readonly stopped?: { readonly cause: unknown };
}

const STOPPED_LINE = 'init: the airlocks are not complete: the files above stay in the tree';

export function detectRecipes(names: readonly string[]): readonly RecipeMatch[] {
  const found = new Map<GeneratedModuleId, string[]>();
  for (const [library, module] of Object.entries(RECIPE_LIBRARIES)) {
    if (!names.includes(library)) continue;
    const libraries = found.get(module) ?? [];
    libraries.push(library);
    found.set(module, libraries);
  }
  return [...found].map(([module, libraries]) => ({ module, libraries }));
}

function airlockLine(file: GeneratedFile, matches: readonly RecipeMatch[]): string {
  if (file.status === 'present') {
    return `init: airlock ${file.path} = kept (the file exists; init never overwrites an airlock)`;
  }
  const match = matches.find((found) => found.module === file.module);
  const evidence =
    match === undefined
      ? 'a recipe airlock imports it'
      : `${match.libraries.join(', ')} in package.json`;
  return `init: airlock ${file.path} = written (evidence: ${evidence})`;
}

export const writeRecipes = (
  project: ProjectInfo,
  placement: AirlockPlacement,
  ports: Ports,
): Op<RecipeResult> =>
  op('writeRecipes')(async (ctx): Promise<RecipeResult> => {
    const matches = detectRecipes(dependencyNames(project.packageJSON));
    if (matches.length === 0) return { airlocks: [], changedFiles: [], lines: [] };
    const airlocks: GeneratedFile[] = [];
    const manifests: string[] = [];
    const wanted = new Set(matches.map((match) => match.module));
    const outcome = await ctx.use(
      settle(
        op('writeRecipeFiles')(async (inner) => {
          await writeTemplates(project, wanted, placement, ports, airlocks);
          const files = { generated: airlocks, changedFiles: [] };
          await inner.use(linkAirlockLibrary(project, placement, files, ports, manifests));
        }),
      ),
    );
    const written = airlocks.filter((file) => file.status === 'written');
    const changedFiles = [...written.map((file) => file.path), ...manifests.toSorted()];
    const lines = airlocks.map((file) => airlockLine(file, matches));
    if (outcome.kind === 'ok') return { airlocks, changedFiles, lines };
    if (changedFiles.length > 0) lines.push(STOPPED_LINE);
    return { airlocks, changedFiles, lines, stopped: { cause: causeOf(outcome) } };
  });
