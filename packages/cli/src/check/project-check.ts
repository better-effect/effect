import { op } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { rowOf } from '@better-effect/lint';
import type { FixMessagePlugin } from '@better-effect/lint';
import { join } from 'node:path';
import type { CheckOptions } from '../check.ts';
import { airlockPlacementOf } from '../init/placement.ts';
import type { AirlockPlacement } from '../init/placement.ts';
import type { Ports } from '../ports.ts';
import {
  effectStillImported,
  filesImportingEffect,
  listLintableFiles,
  listSourceFiles,
  textReadOf,
} from '../project.ts';
import type { CheckFinding, CheckResult, ProjectInfo } from '../types.ts';
import { checkAirlockTemplates } from './airlock-templates.ts';
import { checkAirlocks } from './airlocks.ts';
import { withCatalogueCheck } from './catalogue.ts';
import type { CatalogueLookup } from './catalogue.ts';
import { checkConfigs } from './configs.ts';
import type { LintSource } from './configs.ts';
import { checkDepNames } from './dep-names.ts';
import { docMentions } from './doc-mentions.ts';
import { fallbackNotes } from './fallback-notes.ts';
import { fixMessageFindings } from './fix-messages.ts';
import { checkDuplicates } from './jscpd.ts';
import { eslintLane, outcomeOf, runLanes } from './lanes.ts';
import type { CheckLane } from './lanes.ts';
import type { LintLibrary } from './lint.ts';
import { tscLane } from './tsc.ts';
import { choosePresets, scopeOf } from './presets.ts';
import { LOCKFILES, lockfileChains } from './lockfile.ts';
import { readReport } from './migration-report.ts';
import { missingOptionFindings } from './missing-options.ts';
import { uneditedFileFindings } from './unedited-files.ts';
import { checkPackageJson } from './package-json.ts';
import { removedExportFindings } from './removed-exports.ts';
import { unlistedMarkFindings } from './unlisted-marks.ts';

const lanesOf = (options: CheckOptions): readonly CheckLane[] =>
  options.typecheck === true ? [eslintLane, tscLane] : [eslintLane];

function lintLibraryOf(placement: AirlockPlacement): LintLibrary | undefined {
  return placement.kind === 'library' ? placement : undefined;
}

async function lockfileFindings(
  project: ProjectInfo,
  ports: Ports,
): Promise<CheckResult['findings']> {
  const found: CheckFinding[] = [];
  for (const file of LOCKFILES) {
    const path = join(project.cwd, file);
    if (!(await ports.fs.exists(path))) continue;
    for (const chain of lockfileChains(file, await ports.fs.readText(path))) {
      found.push({
        rule: 'CK-03',
        file,
        message: `Effect package in the dependency tree: ${chain}. Remove or replace the package that pulls it in.`,
      });
    }
  }
  return found;
}

const configFindings = (cwd: string, ports: Ports, failures?: Map<LintSource, unknown>) =>
  op('configFindings')(async (ctx): Promise<readonly CheckFinding[]> => {
    if (failures === undefined) return checkConfigs(cwd, ports);
    return checkConfigs(cwd, ports, async (source, path) => {
      const { text, cause } = await ctx.use(textReadOf(ports, path));
      if (typeof text === 'string') return text;
      if (!failures.has(source)) failures.set(source, cause ?? 'readText gave no text');
      return undefined;
    });
  });

const migrationChecks = (project: ProjectInfo, files: readonly string[], ports: Ports) =>
  op('migrationChecks')(
    async (
      ctx,
    ): Promise<{
      readonly findings: readonly CheckFinding[];
      readonly notes: readonly CheckFinding[];
    }> => {
      const removed = await ctx.use(removedExportFindings(project.cwd, files, ports));
      const report = await ctx.use(readReport(project.cwd, ports));
      const sources = { cwd: project.cwd, files, ports };
      const unlisted = await ctx.use(
        uneditedFileFindings(sources, report?.markedFiles ?? [], unlistedMarkFindings),
      );
      const missing = await ctx.use(
        uneditedFileFindings(sources, report?.optionFiles ?? [], missingOptionFindings),
      );
      return {
        findings: [...removed, ...unlisted, ...missing],
        notes: [...fallbackNotes(report), ...(await ctx.use(docMentions(project.cwd, ports)))],
      };
    },
  );

export const check = (
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin?: FixMessagePlugin,
): Op<CheckResult> =>
  op('check')(async (ctx): Promise<CheckResult> => {
    return ctx.use(checkWithLookup(project, options, ports, plugin, rowOf));
  });

export const checkWithLookup = (
  project: ProjectInfo,
  options: CheckOptions,
  ports: Ports,
  plugin: FixMessagePlugin | undefined,
  lookup: CatalogueLookup,
): Op<CheckResult> =>
  op('checkWithLookup')(async (ctx): Promise<CheckResult> => {
    const lintable = await ctx.use(listLintableFiles(project.cwd, ports));
    const effectFiles = await ctx.use(filesImportingEffect(project.cwd, lintable, ports));
    const presets =
      options.presets ?? choosePresets(effectFiles, scopeOf(project.cwd, options.files ?? []));
    const placement = await ctx.use(airlockPlacementOf(project, ports));
    const lanes = lanesOf(options);
    const laneResults = await ctx.use(
      runLanes(lanes, {
        project,
        ports,
        presets,
        airlockFolder: lintLibraryOf(placement),
      }),
    );
    const source = outcomeOf(laneResults, 'eslint');
    const tsc = outcomeOf(laneResults, 'tsc');
    const files = await ctx.use(listSourceFiles(project.cwd, ports));
    const imported = new Set(await ctx.use(effectStillImported(project.cwd, files, ports)));
    const manifest = checkPackageJson(project.packageJSON, 'package.json', imported);
    const lockfile = await lockfileFindings(project, ports);
    const configs = await ctx.use(configFindings(project.cwd, ports, options.lintConfigFailures));
    const airlocks = await ctx.use(checkAirlocks(project, ports, lanes.includes(tscLane)));
    const templates = await ctx.use(checkAirlockTemplates(project, ports));
    const fixMessages = await fixMessageFindings(plugin);
    const depNames = await checkDepNames(project, ports);
    const migration = await ctx.use(migrationChecks(project, files, ports));
    const duplicates =
      options.duplicates === false
        ? { duplicates: [], unavailable: [] }
        : await ctx.use(checkDuplicates(project, ports));
    const findings = [
      ...source.findings,
      ...tsc.findings,
      ...manifest,
      ...(options.strict ? lockfile : []),
      ...configs,
      ...airlocks,
      ...depNames,
      ...migration.findings,
      ...fixMessages,
      ...(options.strict ? duplicates.duplicates : []),
    ];
    const warnings = [
      ...source.warnings,
      ...(options.strict ? [] : lockfile),
      ...(options.strict ? [] : duplicates.duplicates),
      ...duplicates.unavailable,
      ...templates,
    ];
    const assembled: CheckResult = {
      findings,
      warnings,
      ...(migration.notes.length === 0 ? {} : { notes: migration.notes }),
      clean: findings.length === 0,
      presets,
      progress: { files: source.files, filesWithEffect: effectFiles.length },
      exitCode: findings.length === 0 ? 0 : 1,
    };
    return withCatalogueCheck(assembled, source, lookup);
  });
