import type { Context, ESTree } from '@oxlint/plugins';
import { repairing } from './module-state-fix.ts';
import type { Repair } from './module-state-fix.ts';

export type ModuleStateMessageId =
  | 'moduleLet'
  | 'unfrozenLiteral'
  | 'mutableCollection'
  | 'statefulRegex'
  | 'unfrozenRegex'
  | 'unfrozenErrorBase'
  | 'opaqueValue';

export type Demand = 'published' | 'local' | 'written';

export type Reporter = (
  node: ESTree.Node,
  messageId: ModuleStateMessageId,
  repairs?: readonly Repair[],
  demand?: Demand,
) => void;

export const FIX_COMMAND =
  '. For a mechanical fix, run pnpm nx run tools:module-state -- --fix <file>';

export const HAND_REPAIR =
  '. No mechanical fix applies here. If nothing changes the value, wrap it by hand. If this module changes it, create it inside the function, op or scope that changes it';

export const LOCAL_HAND_REPAIR = '. No mechanical fix applies here';

export const FREEZE_REPAIR = 'wrap it in `Object.freeze`, and each nested literal too';

export const CONST_REPAIR = 'add `as const`';

export const TYPE_REPAIR = 'give it a type that is `readonly` at every level';

export const MOVE_REPAIR = 'create it inside the function that changes it';

export const MESSAGES: Readonly<Record<ModuleStateMessageId, string>> = Object.freeze({
  moduleLet:
    'A module-level `let` or `var` holds state that every caller of this module shares. Fix: use `const` with an immutable value, or move the state into a function, an op or a scope',
  unfrozenLiteral:
    'Any caller can change this module-level object or array. Fix: {{ repair }}{{ next }}',
  mutableCollection:
    'Any caller can change this module-level collection, and `Object.freeze` does not stop that. Fix: type a `Map` or `Set` as `ReadonlyMap` or `ReadonlySet` on a `const` or a `static readonly` field, or move the collection into a function, an op or a scope',
  statefulRegex:
    'A regular expression with the `g` or `y` flag keeps `lastIndex` between calls, and a frozen one throws. Fix: create it inside the function that uses it',
  unfrozenRegex:
    'Any caller can change this module-level regular expression. Fix: wrap it in `Object.freeze`{{ next }}',
  unfrozenErrorBase:
    'A module-level error base class can change. Fix: wrap the call in `Object.freeze`, keep the `NamedErrorConstructor` type on the const, and extend the const{{ next }}',
  opaqueValue:
    'Nothing shows that this module-level value is immutable. Fix: freeze the result with the built-in `Object.freeze`, keep the platform names unshadowed, or create the value inside a function, an op or a scope',
});

function repairText(demand: Demand, repairs: readonly Repair[] | undefined): string {
  if (demand === 'published') return FREEZE_REPAIR;
  if (repairs !== undefined) return repairs[0]?.kind === 'const' ? CONST_REPAIR : FREEZE_REPAIR;
  return demand === 'written' ? MOVE_REPAIR : TYPE_REPAIR;
}

function nextText(demand: Demand, repairs: readonly Repair[] | undefined): string {
  if (repairs !== undefined) return FIX_COMMAND;
  return demand === 'published' ? HAND_REPAIR : LOCAL_HAND_REPAIR;
}

export function reporterOf(context: Context): Reporter {
  return (node, messageId, repairs, demand = 'published') => {
    const data = { repair: repairText(demand, repairs), next: nextText(demand, repairs) };
    if (repairs === undefined) context.report({ node, messageId, data });
    else context.report({ node, messageId, data, fix: (fixer) => repairing(fixer, repairs) });
  };
}
