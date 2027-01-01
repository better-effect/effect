import { isRecord } from '@better-effect/kernel/guards';
import type { JSONValue } from '@better-effect/zf-model';

export interface HealOptions {
  readonly sendsLabelDiffers: boolean;
  readonly runsInStage: number;
  readonly weeklyPart: boolean;
}

export const RUNS_IN_STAGE = 5;
export const WINDOW_HOURS = 72;
export const WEEKLY_PART = false;

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1;

export function optionProblems(value: JSONValue): readonly string[] {
  if (!isRecord(value)) return ['the block is no object'];
  const { runsInStage, weeklyPart, sendsLabelDiffers } = value;
  return [
    ...(sendsLabelDiffers === undefined || typeof sendsLabelDiffers === 'boolean'
      ? []
      : ['sendsLabelDiffers is no boolean']),
    ...(runsInStage === undefined || isCount(runsInStage)
      ? []
      : ['runsInStage is no whole number from 1 up']),
    ...(weeklyPart === undefined || typeof weeklyPart === 'boolean'
      ? []
      : ['weeklyPart is no boolean']),
  ];
}

export function optionsOf(value: JSONValue | undefined): HealOptions {
  const given = isRecord(value) ? value : {};
  const { runsInStage, weeklyPart } = given;
  return {
    sendsLabelDiffers: given['sendsLabelDiffers'] === true,
    runsInStage: isCount(runsInStage) ? runsInStage : RUNS_IN_STAGE,
    weeklyPart: typeof weeklyPart === 'boolean' ? weeklyPart : WEEKLY_PART,
  };
}
