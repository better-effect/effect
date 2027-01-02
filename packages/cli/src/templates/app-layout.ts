import type { ImportStyle } from '../types.ts';
import { importLines } from './imports.ts';

export const configText = (): string =>
  [
    '/** The variables that the entry file of the app reads from its platform. */',
    'export type Environment = Readonly<Record<string, string | undefined>>;',
    '',
    '/** The values that differ per environment. */',
    'export interface AppConfig {',
    '  readonly environment: string;',
    '}',
    '',
    '/** The values that hold when the environment sets no override. */',
    "export const CONFIG_DEFAULTS: AppConfig = Object.freeze({ environment: 'development' });",
    '',
    '/** Reads each value from the environment, or takes its default. */',
    'export function readConfig(environment: Environment): AppConfig {',
    "  return { environment: environment['APP_ENV'] ?? CONFIG_DEFAULTS.environment };",
    '}',
    '',
  ].join('\n');

const WITH_CONFIG = Object.freeze([
  "import type { AppConfig } from './config.ts';",
  '',
  'const factoriesFor = (config: AppConfig) => ({ config: () => config });',
  '',
  '/** Builds the shared setup of this app; the entry file calls it once with its config. */',
  'export const makeApp = (config: AppConfig): Wiring<ReturnType<typeof factoriesFor>> =>',
  '  wire(factoriesFor(config), { eager: true });',
  '',
]);

const WITHOUT_CONFIG = Object.freeze([
  '',
  'const factories = () => ({});',
  '',
  '/** Builds the shared setup of this app; the entry file calls it once. */',
  'export const makeApp = (): Wiring<ReturnType<typeof factories>> =>',
  '  wire(factories(), { eager: true });',
  '',
]);

export const depsText = (importStyle: ImportStyle, hasUserConfig: boolean): string =>
  [
    ...importLines(importStyle, [{ from: 'wire', values: ['wire'], types: ['Wiring'] }]),
    ...(hasUserConfig ? WITHOUT_CONFIG : WITH_CONFIG),
  ].join('\n');
