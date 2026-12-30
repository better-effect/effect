import { existsSync, readFileSync } from 'node:fs';
import type { HeldLimits } from './model.ts';

const NO_LIMITS: HeldLimits = Object.freeze({});

function limitIn(text: string, key: string): number | undefined {
  const head = `- \`${key}\`:`;
  const line = text.split('\n').find((each) => each.startsWith(head));
  if (line === undefined) return undefined;
  const word = /^\s*(\d+)\.(?:\s|$)/u.exec(line.slice(head.length))?.[1];
  return word === undefined ? 0 : Number(word);
}

export function heldLimitsOfText(text: string): HeldLimits {
  return { plan: limitIn(text, 'wip-plan'), code: limitIn(text, 'wip-code') };
}

export function heldLimitsFromFile(file: string): HeldLimits {
  return existsSync(file) ? heldLimitsOfText(readFileSync(file, 'utf8')) : NO_LIMITS;
}
