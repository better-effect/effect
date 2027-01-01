import { isDirectorState, HOME_VARIABLE } from '@better-effect/zf-model';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { historyReader } from '../server/history-reader.ts';
import { orderEvidence } from '../model/pick-order.ts';
import { readFile } from 'node:fs/promises';
import { BoardError } from './board-error.ts';
import { errorMessage, isRecord } from '@better-effect/kernel/guards';
import type { Op } from '@better-effect/kernel';
import { airlock, run } from '@better-effect/kernel';
import {
  trackerSources,
  chooseWhole,
  candidates,
  pickReport,
  LATE_ROUND,
  PICK_LIMIT,
  OWN_HINT,
  vendorOf,
  modelsSetupOf,
  WORK_STATES,
  STAGE_ORDER,
  PRIORITY_ORDER,
} from '@better-effect/tools-pick';
import type { ModelsSetup } from '@better-effect/tools-pick';
import { BOARD_CONFIG, SNAPSHOT_FAILED_MS, SNAPSHOT_KEEP_MS } from '../config.ts';
import { snapshotCache } from '../server/snapshot-cache.ts';
import { mentionsDebt } from '@better-effect/tools-pick/workflows';
import type { Catalog, Queue, ReadWorkspace, LocalTimer, Profile } from '../model/workflow.ts';

const stages = Object.freeze(['decide', ...STAGE_ORDER]);
interface Setup extends ModelsSetup {
  readonly routes: Catalog['routes'];
}

function readSetup(): Op<Setup, BoardError> {
  return airlock({
    classify: (err) => new BoardError({ message: errorMessage(err) }),
    retryOnError: false,
  })(async (signal) => {
    const config: unknown = JSON.parse(
      await readFile(new URL('../../../../config/ze-factory.json', import.meta.url), {
        encoding: 'utf8',
        signal,
      }),
    );
    if (!isRecord(config) || typeof config['processFolder'] !== 'string')
      return { routes: {}, vendors: [], reviewers: [] };
    const folder = config['processFolder'];
    const modelsFile = config['modelsFile'];
    const models = modelsSetupOf(
      typeof modelsFile === 'string'
        ? fileURLToPath(new URL(`../../../../../${modelsFile}`, import.meta.url))
        : undefined,
    );
    const decide = config['decide'];
    const top =
      isRecord(decide) && decide['quorum'] === 'top-models' ? models.topModels : undefined;
    const { vendors, reviewers } = models;
    const entries = await Promise.all(
      [
        ...STAGE_ORDER,
        'process-docs-by-request',
        'in-plan-by-kind-of-issue',
        'in-green-by-kind-of-plan',
        'in-red-by-kind-of-plan',
        'in-plan-review-by-conclusion',
        'in-merge-after-an-ejection',
      ].map(async (name) => {
        let file = STAGE_ORDER.includes(name) ? `in-${name}` : name;
        if (name === 'red-review') file = 'in-red-review-by-kind-of-work';
        const md = await readFile(
          new URL(`../../../../../${folder}/routes/${file}.md`, import.meta.url),
          'utf8',
        );
        const rules =
          md
            .split('<switch>')
            .at(-1)
            ?.split('</switch>')[0]
            ?.split('\n')
            .filter((l) => l.startsWith('- '))
            .map((l) => l.slice(2).replaceAll('`', '')) ?? [];
        return [name, rules] as const;
      }),
    );
    return {
      routes: Object.fromEntries(entries),
      vendors,
      reviewers,
      ...(top === undefined ? {} : { topModels: top }),
    };
  });
}

function localTimer(): Op<LocalTimer | undefined, BoardError> {
  return airlock({
    classify: (err) => new BoardError({ message: errorMessage(err) }),
    retryOnError: false,
  })(async (signal) => {
    const home = process.env[HOME_VARIABLE] ?? join(homedir(), '.better-effect', 'agent-director');
    const parsed: unknown = JSON.parse(
      await readFile(join(home, 'state.json'), { encoding: 'utf8', signal }),
    );
    if (!isDirectorState(parsed) || parsed.repository !== BOARD_CONFIG.repo) return undefined;
    const { maxItems, maxItemsPerSlot, maxMinutes } = parsed.caps;
    if (maxItems !== null || maxItemsPerSlot !== null || maxMinutes === null) return undefined;
    return { startId: parsed.startId, minutes: maxMinutes, startedAt: parsed.startedAt };
  });
}
export function workspaceReader(): Op<ReadWorkspace, BoardError> {
  return airlock({
    classify: (err) => new BoardError({ message: errorMessage(err) }),
    retryOnError: false,
  })(async () => {
    const setup = await run(readSetup());
    const routes = setup.kind === 'ok' ? setup.value.routes : {};
    const { vendors, reviewers, topModels } =
      setup.kind === 'ok' ? setup.value : modelsSetupOf(undefined);
    const topPart = topModels === undefined ? {} : { topModels };
    const load = async () => {
      const ports = trackerSources();
      const result = await run(ports.board(BOARD_CONFIG.repo));
      if (result.kind !== 'ok') return undefined;
      const board = result.value;
      const details = ports.details(BOARD_CONFIG.repo);
      const project = async (profiles?: readonly Profile[]): Promise<Catalog | undefined> => {
        const workers = profiles?.map(({ id, model }) => ({
          id,
          model,
          vendor: vendorOf(model, vendors),
          states: [...WORK_STATES, 'decide'],
          vendorRules: vendors,
          sameVendorReviewer: reviewers.includes(vendorOf(model, vendors)),
          ...topPart,
        }));

        const report = await run(pickReport(board, workers ? { details, workers } : undefined));
        if (report.kind !== 'ok') return undefined;
        return {
          at: board.now,

          routes,
          order: stages,
          lateRound: LATE_ROUND,
          priorities: PRIORITY_ORDER,
          verified: workers !== undefined,
          poolSize: workers?.length ?? 0,
          issues: report.value.flatMap((row, index) => {
            const issue = board.issues[index];
            if (issue === undefined) return [];
            return {
              ...row,
              title: issue.title,
              labels: issue.labels,
              blocking: issue.blocking,
              blockedBy: issue.blockedBy,
              createdAt: issue.createdAt,
              mentionsDebt: mentionsDebt(issue.body),
            };
          }),
        };
      };
      const catalog = await project();
      const verify = async (profiles: readonly Profile[]) => project(profiles);
      let verified: ReturnType<typeof verify> | undefined;
      let previous = '';
      return {
        board,
        details,
        catalog,
        checked: async (profiles: readonly Profile[]) => {
          const key = JSON.stringify(profiles);
          if (!verified || previous !== key) {
            verified = verify(profiles);
            previous = key;
          }
          return await verified;
        },
      };
    };
    const snapshot = snapshotCache(load, {
      now: Date.now,
      keepMs: SNAPSHOT_KEEP_MS,
      failedMs: SNAPSHOT_FAILED_MS,
    });
    const evaluate = async (
      worker: string,
      model: string,
      preview: boolean,
    ): Promise<Queue | undefined> => {
      const data = await snapshot();
      if (!data) return undefined;
      const profile = {
        id: worker,
        model,
        vendor: vendorOf(model, vendors),
        states: [...WORK_STATES, 'decide'],
        vendorRules: vendors,
        sameVendorReviewer: reviewers.includes(vendorOf(model, vendors)),
        ...topPart,
      };
      if (preview) {
        const items = candidates(data.board, profile)
          .slice(0, PICK_LIMIT)
          .map((c) => ({
            number: c.issue.number,
            title: c.issue.title,
            state: c.state,
            priority: c.priority,
            pull: c.pull?.number,
            hint: c.held ? 'Lower priority due to work limits' : '',
          }));
        return { worker, model, items, at: data.board.now };
      }
      const reasons = new Map<number, string>();
      const conflicts = new Set<number>();
      const result = await run(
        chooseWhole(data.board, profile, data.details, PICK_LIMIT, {
          skip: (id, why) => {
            reasons.set(id, why);
          },
          conflict: (id) => {
            conflicts.add(id);
          },
        }),
      );
      if (result.kind !== 'ok') return undefined;
      const queue: Queue = {
        worker,
        model,
        items: result.value,
        continuing: result.value
          .filter((item) => item.hint === OWN_HINT)
          .map((item) => item.number),
        at: Date.now(),
      };
      return { ...queue, evidence: orderEvidence(data.board, profile, queue, reasons, conflicts) };
    };
    const recent = new Map<string, { until: number; value: ReturnType<typeof evaluate> }>();
    const queue: ReadWorkspace['queue'] = async (worker, model, preview) => {
      if (preview) return await evaluate(worker, model, true);
      const id = JSON.stringify([worker, model]);
      for (const [key, item] of recent) if (item.until <= Date.now()) recent.delete(key);
      const seen = recent.get(id);
      if (seen) return await seen.value;
      if (recent.size >= 6) return undefined;
      const value = evaluate(worker, model, false);
      recent.set(id, { until: Date.now() + 120000, value });
      return await value;
    };
    return {
      history: historyReader(),
      timer: async () => {
        const result = await run(localTimer());
        return result.kind === 'ok' ? result.value : undefined;
      },
      catalog: async (verify, profiles = []) => {
        const data = await snapshot();
        return verify ? await data?.checked(profiles) : data?.catalog;
      },
      queue,
    };
  });
}
