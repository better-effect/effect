import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { buildSite, createSiteCopies } from './support/site-copy.ts';

const BUILD_TIMEOUT_MS = 120_000;
const RULES_PAGE = 'docs/rules/lint-rules/index.html';
const EXPECTED_TITLE = 'Lint rules';
const PROBE_RULE = 'probe-rule';
const PROBE_TEXT = 'Only the copied rules file has this section.';
const PROBE_SECTION = `\n## ${PROBE_RULE}\n\n${PROBE_TEXT}\n`;
const RULE_SECTION = /^## ([a-z][a-z0-9-]*)$/gm;
const PAGE_HEADING = /<h1[^>]*>([^<]*)<\/h1>/;
const SECTION_HEADING = /<h2\b[^>]*\bid="([^"]*)"/g;
const SIDEBAR = /<nav\b[^>]*\bclass="sidebar(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/nav>/;
const CURRENT_LINK =
  /<a\b(?=[^>]*\baria-current="page")[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g;
const TAG = /<[^>]*>/g;

const copies = createSiteCopies('rules-');
let generatedRules = '';
let rulesPage = '';

const capturesOf = (pattern: RegExp, text: string): readonly string[] =>
  [...text.matchAll(pattern)].map(([, capture]) => capture ?? '');

const currentLinksOf = (html: string): readonly (readonly [string, string])[] =>
  [...(SIDEBAR.exec(html)?.[1] ?? '').matchAll(CURRENT_LINK)].map(
    ([, href, label]) => [href ?? '', (label ?? '').replaceAll(TAG, '').trim()] as const,
  );

beforeAll(async () => {
  const { root, rulesFile } = copies.copy();
  generatedRules = readFileSync(rulesFile, 'utf8');
  appendFileSync(rulesFile, PROBE_SECTION);
  const outDir = path.join(root, 'dist');
  await buildSite(root, outDir);
  const file = path.join(outDir, RULES_PAGE);
  rulesPage = existsSync(file) ? readFileSync(file, 'utf8') : '';
}, BUILD_TIMEOUT_MS);

afterAll(() => {
  copies.removeAll();
});

describe('website rules page', () => {
  it('[WRP-01] every section of the generated rules file is a heading of the rules page', () => {
    const ruleNames = capturesOf(RULE_SECTION, generatedRules);
    const anchors = capturesOf(SECTION_HEADING, rulesPage);
    expect(ruleNames.length).toBeGreaterThan(0);
    expect(PAGE_HEADING.exec(rulesPage)?.[1]).toBe(EXPECTED_TITLE);
    expect(ruleNames.filter((ruleName) => !anchors.includes(ruleName))).toEqual([]);
  });

  it('[WRP-02] a section added to the rules file is on the page of the next build', () => {
    expect(capturesOf(RULE_SECTION, generatedRules)).not.toContain(PROBE_RULE);
    expect(capturesOf(SECTION_HEADING, rulesPage)).toContain(PROBE_RULE);
    expect(rulesPage).toContain(PROBE_TEXT);
  });

  it(
    '[WRP-03] a missing rules file fails the build and names the file',
    async () => {
      const { root, rulesFile } = copies.copy();
      rmSync(rulesFile);
      await expect(buildSite(root, path.join(root, 'dist'))).rejects.toThrow(/lint-rules\.md/);
    },
    BUILD_TIMEOUT_MS,
  );

  it('[WRP-04] the sidebar marks the rules page as the current page', () => {
    expect(currentLinksOf(rulesPage)).toEqual([['/docs/rules/lint-rules/', EXPECTED_TITLE]]);
  });
});
