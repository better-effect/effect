import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { OrderEntry } from '@better-effect/zf-model';
import {
  allowedEffectsOf,
  docLookup,
  markerLookup,
  newestMarkerOf,
  readPackDocs,
  statePackOf,
} from '@better-effect/zf-process-rules';
import type { CodeLookup, Marker, StatePack } from '@better-effect/zf-process-rules';
import type { Claimed } from '@better-effect/zf-claims';
import type { PrepareContext } from './order-build.ts';

export const PACK_PROBLEM = 'state-pack-problem';
const PROBLEMS_SHOWN = 10;

export interface OrderSteps {
  readonly pack: StatePack | undefined;
  readonly codes: CodeLookup;
}

function codesOf(context: PrepareContext, docs: ReadonlyMap<string, string>): CodeLookup {
  const known = docLookup(docs, context.layout.folder);
  const markers = markerLookup(context.markerRows ?? new Map());
  return (code) => known(code) ?? markers(code);
}

export function orderStepsOf(
  context: PrepareContext,
  claimed: Claimed,
  route: { readonly entry: OrderEntry; readonly markers: readonly Marker[] },
): Op<OrderSteps> {
  return op('order-steps')(async (ctx) => {
    const { folder } = context.layout;
    const { state } = claimed;
    const entry = `${folder}/${route.entry.path}`;
    const docs = await ctx.use(
      readPackDocs(
        { folder, mainClone: context.mainClone, readText: context.files.readText },
        entry,
      ),
    );
    const codes = codesOf(context, docs);
    const built = statePackOf({
      folder,
      docs,
      entry,
      state,
      marker: newestMarkerOf(route.markers, state)?.key,
      effects: allowedEffectsOf(state),
    });
    if (built.kind === 'pack') return { pack: built.pack, codes };
    context.log?.event({
      slot: claimed.slot,
      runId: claimed.runId,
      event: PACK_PROBLEM,
      detail: { entry, problems: built.problems.slice(0, PROBLEMS_SHOWN).join('; ') },
    });
    return { pack: undefined, codes };
  });
}
