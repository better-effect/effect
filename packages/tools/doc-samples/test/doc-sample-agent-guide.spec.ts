import { describe, expect, it } from '@rstest/core';
import { runDocSamples } from '../src/doc-sample-run.ts';
import { SETTINGS, WORKSPACE, pageRootWith } from './support/doc-sample-fixture.ts';
const RUN_TIMEOUT_MS = 120_000;

describe('doc samples in the agent guide', () => {
  it(
    '[DX-39] classic-only zod calls and Valibot imports each report a type problem',
    () => {
      const classic = runDocSamples({
        pageRoot: pageRootWith({
          'docs/agent-guide/classic.md': [
            '# Classic-only call',
            '',
            '```ts',
            "import { z } from 'zod/mini';",
            "console.log(z.string().email().parse('person@example.com'));",
            '```',
          ],
        }),
        workspace: WORKSPACE,
        settings: SETTINGS.run,
      });
      expect(classic.problems).toHaveLength(1);
      expect(classic.problems[0]).toMatchObject({ kind: 'type' });
      expect(classic.problems[0]?.message).toMatch(/^TS2339: [\s\S]*'email'[\s\S]*$/u);

      const valibot = runDocSamples({
        pageRoot: pageRootWith({
          'docs/agent-guide/valibot.md': [
            '# Valibot import',
            '',
            '```ts',
            "import * as v from 'valibot';",
            'console.log(v.string());',
            '```',
          ],
        }),
        workspace: WORKSPACE,
        settings: SETTINGS.run,
      });
      expect(valibot.problems).toHaveLength(1);
      expect(valibot.problems[0]).toMatchObject({ kind: 'type' });
      expect(valibot.problems[0]?.message).toMatch(/^TS2307: [\s\S]*'valibot'[\s\S]*$/u);
    },
    RUN_TIMEOUT_MS,
  );
});
