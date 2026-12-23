import type { ESLint } from 'eslint';
import localPlugin from './local.plugin.ts';

function isEslintPlugin(value: unknown): value is ESLint.Plugin {
  return typeof value === 'object' && value !== null && 'rules' in value;
}

const plugin: unknown = localPlugin;

export const localEslintPlugin: ESLint.Plugin = isEslintPlugin(plugin) ? plugin : { rules: {} };
