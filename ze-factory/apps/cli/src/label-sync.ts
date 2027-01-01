import { cwd } from 'node:process';
import { mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ghCall } from '@better-effect/tools-pick';
import { classifyFrom, labelCatalog, labelDrift } from '@better-effect/zf-process-rules';
import type { LabelChange, RemoteLabel } from '@better-effect/zf-process-rules';
import type { Flags } from '@better-effect/zf-model';
import { repositoryOf } from '@better-effect/zf-eligibility';
import path from 'node:path';
import { readConfig } from './cli-modes.ts';
import { ContributeExit } from './exit-report.ts';
import type { MainRuntime } from './main-runtime.ts';
import { toExit } from './main-wiring.ts';

export function request(args: readonly string[]): Op<string, ContributeExit> {
  return mapError(
    ghCall(['api', ...args]),
    (error) => new ContributeExit({ code: 1, line: error.message }),
  );
}

function inventory(
  endpoint: string,
  catalog: ReturnType<typeof labelCatalog>,
): Op<readonly LabelChange[], ContributeExit> {
  return op<{ errors: ContributeExit }>('label-inventory')(async (ctx) => {
    const text = await ctx.use(
      request([
        '--paginate',
        `${endpoint}?per_page=100`,
        '--jq',
        '.[] | [.name,.color,.description // ""] | @tsv',
      ]),
    );
    const rows: RemoteLabel[] = [];
    for (const line of text.split('\n')) {
      if (line === '') continue;
      const [name, color, description] = line.split('\t');
      if (name === undefined || color === undefined || description === undefined)
        return ctx.fail(new ContributeExit({ code: 1, line: 'Incomplete label inventory' }));
      rows.push({ name, color, description });
    }
    return labelDrift(catalog, rows);
  });
}

function replacements(text: string): readonly string[] {
  return /^Migration replaces: (.+)$/mu.exec(text)?.[1]?.split(', ') ?? [];
}

function authors(acts: Readonly<Record<string, string>> = {}) {
  return { bots: Object.keys(acts), maintainers: Object.values(acts) };
}

export interface LabelSource {
  readonly classifyFrom?: number | undefined;
  readonly repository: string;
  readonly endpoint: string;
  readonly catalog: ReturnType<typeof labelCatalog>;
  readonly replacements: readonly string[];
  readonly bots: readonly string[];
  readonly maintainers: readonly string[];
}

export function labelSource(flags: Flags, runtime: MainRuntime): Op<LabelSource, ContributeExit> {
  return op<{ errors: ContributeExit }>('label-source')(async (ctx) => {
    const files = runtime.ownFiles;
    const config = await ctx.use(mapError(readConfig(flags, { cwd: cwd(), files }), toExit));
    const read = (file: string) => mapError(files.readText(path.resolve(cwd(), file)), toExit);
    const named = repositoryOf((await ctx.use(read(config.repositoryFile))) ?? '');
    if (named.kind !== 'ok') return ctx.fail(toExit(named.error));
    const repository = named.value;
    const text =
      config.labelsFile !== undefined ? ((await ctx.use(read(config.labelsFile))) ?? '') : '';
    const catalog = labelCatalog(text);
    if (catalog.length === 0)
      return ctx.fail(new ContributeExit({ code: 1, line: 'Missing or malformed label catalog' }));
    const endpoint = `repos/${repository}/labels`;
    return {
      repository,
      classifyFrom: classifyFrom(config.jobOptions?.['triage']),
      catalog,
      endpoint,
      replacements: replacements(text),
      ...authors(config.github?.actsFor),
    };
  });
}

export function maintainer(maintainers: readonly string[]): Op<string, ContributeExit> {
  return op<{ errors: ContributeExit }>('label-maintainer')(async (ctx) => {
    const login = (await ctx.use(request(['user', '--jq', '.login']))).trim();
    if (!maintainers.includes(login))
      return ctx.fail(
        new ContributeExit({
          code: 1,
          line: `The GitHub CLI user ${login} is not a configured maintainer`,
        }),
      );
    return login;
  });
}

export function syncLabels(
  flags: Flags,
  runtime: MainRuntime,
  apply: boolean,
): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('sync-labels')(async (ctx) => {
    const { repository, catalog, endpoint, maintainers } = await ctx.use(
      labelSource(flags, runtime),
    );
    if (apply) {
      const login = await ctx.use(maintainer(maintainers));
      runtime.terminal.out(`Synchronizing ${repository} labels as ${login}`);
    }
    const changes = await ctx.use(inventory(endpoint, catalog));
    for (const change of changes) {
      if (change.kind === 'unknown') {
        runtime.terminal.out(`unknown ${change.name}`);
        continue;
      }
      const { name, color, description } = change.label;
      runtime.terminal.out(`${change.kind} ${name}`);
      if (!apply) continue;
      const target =
        change.kind === 'create'
          ? ['-X', 'POST', endpoint, '-f', `name=${name}`]
          : [
              '-X',
              'PATCH',
              `${endpoint}/${encodeURIComponent(change.previous)}`,
              '-f',
              `new_name=${name}`,
            ];
      await ctx.use(
        request([...target, '-f', `color=${color}`, '-f', `description=${description}`]),
      );
    }
    const remaining = apply ? await ctx.use(inventory(endpoint, catalog)) : changes;
    runtime.terminal.out(`${repository} · ${String(remaining.length)} label differences`);
    if (remaining.length > 0)
      return ctx.fail(
        new ContributeExit({ code: 1, line: 'Repository labels differ from the catalog' }),
      );
    return 0;
  });
}
