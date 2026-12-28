import { causeOf, panic, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { ensureAirlockLibrary } from '../airlock-library.ts';
import { airlockPlacementOf } from '../init/placement.ts';
import type { UpgradeStages } from '../upgrade.ts';
import type { ProjectInfo } from '../types.ts';
import { beginStage } from './run.ts';
import type { Run } from './run.ts';

export async function generateStage(
  runState: Run,
  project: ProjectInfo,
): Promise<Awaited<ReturnType<UpgradeStages['generate']>>> {
  beginStage(runState, 'generate');
  const generated = await runState.stages.generate(project, [...runState.changed], runState.ports);
  for (const file of generated) if (file.status === 'written') runState.changed.add(file.path);
  for (const file of await operationValue(
    ensureAirlockLibrary(project, generated, [...runState.changed], runState.ports),
  ))
    runState.changed.add(file);
  return generated;
}

export async function regenerateAfterRepair(
  runState: Run,
  project: ProjectInfo,
  repaired: Awaited<ReturnType<UpgradeStages['repair']>>,
  first: Awaited<ReturnType<UpgradeStages['generate']>>,
): Promise<Awaited<ReturnType<UpgradeStages['generate']>>> {
  if (repaired.unknownFailureSites.length === 0) return first;
  const again = await runState.stages.generate(project, [...repaired.changedFiles], runState.ports);
  for (const file of again) if (file.status === 'written') runState.changed.add(file.path);
  const added = await operationValue(
    ensureAirlockLibrary(project, again, repaired.changedFiles, runState.ports),
  );
  const placement = await operationValue(airlockPlacementOf(project, runState.ports));
  for (const file of added) {
    runState.changed.add(file);
    if (
      file === `${placement.folder}/package.json` &&
      placement.kind === 'library' &&
      placement.isLinked &&
      placement.name !== undefined
    )
      runState.notes.push(`init: run the package manager install to link ${placement.name}`);
  }
  const known = new Set(first.map((file) => file.module));
  return [...first, ...again.filter((file) => !known.has(file.module))];
}

async function operationValue<Value>(operation: Op<Value>): Promise<Value> {
  const result = await run(operation);
  return result.kind === 'ok' ? result.value : panic(causeOf(result));
}
