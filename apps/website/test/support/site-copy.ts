import { cpSync, globSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';

const SITE_ROOT = path.resolve(import.meta.dirname, '../..');
const REPOSITORY_ROOT = path.resolve(SITE_ROOT, '../..');
const TEMPORARY_ROOT = path.join(SITE_ROOT, '.tmp');
const SITE_FOLDER = 'apps/website';
const RULES_FILE = 'docs/rules/lint-rules.md';
export const GUIDE_FILE = 'docs/site/nav/guide.json';
const PACKAGES_FOLDER = 'packages';
const API_PAGES = `${PACKAGES_FOLDER}/*/docs/*.md`;
const ASTRO = 'astro';
const PROJECT_ENTRIES: readonly string[] = [
  'astro.config.ts',
  'tsconfig.json',
  'src',
  'package.json',
];

type Build = (config: {
  readonly root: string;
  readonly outDir: string;
  readonly logLevel: 'error';
}) => Promise<unknown>;

export interface SiteCopy {
  readonly root: string;
  readonly rulesFile: string;
  readonly packagesDir: string;
}

export interface SiteCopies {
  readonly copy: () => SiteCopy;
  readonly removeAll: () => void;
}

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isBuild(value: unknown): value is Build {
  return typeof value === 'function';
}

export function createSiteCopies(prefix: string): SiteCopies {
  const rooms: string[] = [];
  return {
    copy: () => {
      mkdirSync(TEMPORARY_ROOT, { recursive: true });
      const room = mkdtempSync(path.join(TEMPORARY_ROOT, prefix));
      rooms.push(room);
      const root = path.join(room, SITE_FOLDER);
      for (const name of PROJECT_ENTRIES) {
        cpSync(path.join(SITE_ROOT, name), path.join(root, name), { recursive: true });
      }
      const rulesFile = path.join(room, RULES_FILE);
      cpSync(path.join(REPOSITORY_ROOT, RULES_FILE), rulesFile);
      cpSync(path.join(REPOSITORY_ROOT, GUIDE_FILE), path.join(room, GUIDE_FILE));
      for (const page of globSync(API_PAGES, { cwd: REPOSITORY_ROOT })) {
        cpSync(path.join(REPOSITORY_ROOT, page), path.join(room, page));
      }
      return { root, rulesFile, packagesDir: path.join(room, PACKAGES_FOLDER) };
    },
    removeAll: () => {
      for (const room of rooms) rmSync(room, { recursive: true, force: true });
    },
  };
}

export async function buildSite(root: string, outDir: string): Promise<void> {
  const astro: unknown = await import(ASTRO);
  const build: unknown = isRecord(astro) ? Reflect.get(astro, 'build') : undefined;
  if (!isBuild(build)) return Promise.reject(new Error('astro exports no build function'));
  await build({ root, outDir, logLevel: 'error' });
}
