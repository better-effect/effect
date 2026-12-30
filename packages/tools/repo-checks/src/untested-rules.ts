import { notImplemented } from '@better-effect/kernel';
import type { RecipeSource } from './recipe-source.ts';

export interface RecipeTest extends RecipeSource {
  readonly recipe: string;
}

export const untestedRules: (spec: string, tests: readonly RecipeTest[]) => readonly string[] =
  notImplemented;
