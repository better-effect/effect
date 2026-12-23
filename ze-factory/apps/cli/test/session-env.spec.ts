import { deniedNamesOf, tried, valueOp, CoreError } from '@better-effect/zf-model';
import { CLAUDE_DENIED } from '@better-effect/zf-harness-claude';
import type { ModelProof } from '@better-effect/zf-harness-contract';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { fakeHarness, fakeHarnesses } from '@better-effect/zf-harness-contract/testkit';
import {
  ENV_MARK,
  envFileOf,
  envFileText,
  envLine,
  JOB_VARIABLE,
  jobSessionEnv,
  jobUnset,
  keyVariablesOf,
  sessionEnv,
  provesModel,
  shellQuote,
  sourceLine,
} from '@better-effect/zf-sessions';
import { ok, settle } from '@better-effect/kernel';
import type { HarnessID } from '@better-effect/zf-model';
import { HOME, NX_CACHE } from '@better-effect/zf-sessions/testkit';

function withClaude(line: RegExp): ModelProof {
  return { line, prefixes: ['claude-'] };
}
const harnessOf = (kind: HarnessID): ReturnType<typeof fakeHarness> =>
  fakeHarness(kind, kind === 'claude' ? { denied: CLAUDE_DENIED } : {});
const KEYS =
  'ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_USE_VERTEX CLAUDE_CODE_USE_FOUNDRY OPENAI_API_KEY CODEX_API_KEY OPENAI_BASE_URL OPENROUTER_API_KEY DEEPSEEK_API_KEY ZAI_API_KEY ZHIPU_API_KEY GEMINI_API_KEY GOOGLE_API_KEY XAI_API_KEY GROK_API_KEY GH_TOKEN GITHUB_TOKEN NX_WORKSPACE_ROOT_PATH CLAUDECODE CLAUDE_CODE_ENTRYPOINT CLAUDE_CODE_MESSAGING_SOCKET CLAUDE_CODE_MESSAGING_TOKEN CLAUDE_CODE_SESSION_ID CLAUDE_CODE_SSE_PORT VSCODE_IPC_HOOK VSCODE_IPC_HOOK_CLI VSCODE_GIT_IPC_HANDLE';
const PRINT = "printf 'ad-env-%s-%s\\n' ok n1";
const GUARD = 'test "$GIT_CONFIG_VALUE_0" = no-push://agent-director';

function claudeEnv(): ReturnType<typeof sessionEnv> {
  return sessionEnv({
    home: HOME,
    nxCache: NX_CACHE,
    slot: 'mbp-worker-1',
    model: 'claude-sonnet-5-5',
    harness: harnessOf('claude'),
  });
}

const CLAUDE_SEEDS = { claude: { denied: CLAUDE_DENIED } };

describe('session environment: unit tests generated from this BDD description: Given a slot, a model and a harness, When the environment of its pane and the line that sets it are made, Then the pane has no Nx cloud, a file in the run folder holds the same content as the long line, the short line sources the quoted file and prints the proof, a job pane gets its job variable and its unset list without duplicates (ADEV-15, ADEV-16, ADEV-17), gh has no login, git push has no target, every key variable is unset, the line holds no mark that it prints, a value is quoted for the shell, and the model proof reads one screen line and never takes the echo of the typed harness line, quoted or not, as a proof; and the try helper turns a failure into a value', () => {
  it('[ADEV-01] the pane environment holds the guards of the epic in their order', () => {
    expect(Object.entries(claudeEnv())).toStrictEqual([
      ['GH_CONFIG_DIR', `${HOME}/gh-empty`],
      ['GH_TOKEN', ''],
      ['GITHUB_TOKEN', ''],
      ['GH_PROMPT_DISABLED', '1'],
      ['GIT_CONFIG_COUNT', '1'],
      ['GIT_CONFIG_KEY_0', 'remote.origin.pushurl'],
      ['GIT_CONFIG_VALUE_0', 'no-push://agent-director'],
      ['NX_CACHE_DIRECTORY', NX_CACHE],
      ['NX_DAEMON', 'false'],
      ['NX_NO_CLOUD', 'true'],
      ['AGENT_DIRECTOR_SLOT', 'mbp-worker-1'],
    ]);
  });

  it('[ADEV-02] the posix line exports the values, unsets every key variable, tests the push guard and prints the nonce', () => {
    const line = envLine({
      env: claudeEnv(),
      unset: keyVariablesOf(fakeHarnesses(CLAUDE_SEEDS)),
      nonce: 'n1',
      shell: 'posix',
    });
    expect(line).toBe(
      `export GH_CONFIG_DIR='${HOME}/gh-empty' GH_PROMPT_DISABLED='1' GIT_CONFIG_COUNT='1' GIT_CONFIG_KEY_0='remote.origin.pushurl' GIT_CONFIG_VALUE_0='no-push://agent-director' NX_CACHE_DIRECTORY='${NX_CACHE}' NX_DAEMON='false' NX_NO_CLOUD='true' AGENT_DIRECTOR_SLOT='mbp-worker-1' && unset ${KEYS} && ${GUARD} && ${PRINT}`,
    );
    expect(line).not.toContain(`${ENV_MARK}-`);
  });

  it('[ADEV-03] OpenCode keeps its model in the exported line, quoted for the shell', () => {
    const env = sessionEnv({
      home: HOME,
      nxCache: NX_CACHE,
      slot: 'mbp-worker-1',
      model: 'openrouter/glm-5',
      harness: harnessOf('opencode'),
    });
    const line = envLine({ env, unset: [], nonce: 'n1', shell: 'posix' });
    expect(line).toContain(`OPENCODE_CONFIG_CONTENT='{"model":"openrouter/glm-5"}'`);
    expect(line).not.toContain('unset');
  });

  it('[ADEV-04] the fish line uses set -gx, set -e, the push guard and then the print', () => {
    const line = envLine({
      env: claudeEnv(),
      unset: keyVariablesOf(fakeHarnesses(CLAUDE_SEEDS)),
      nonce: 'n1',
      shell: 'fish',
    });
    expect(line).toBe(
      `set -gx GH_CONFIG_DIR '${HOME}/gh-empty'; set -gx GH_PROMPT_DISABLED '1'; set -gx GIT_CONFIG_COUNT '1'; set -gx GIT_CONFIG_KEY_0 'remote.origin.pushurl'; set -gx GIT_CONFIG_VALUE_0 'no-push://agent-director'; set -gx NX_CACHE_DIRECTORY '${NX_CACHE}'; set -gx NX_DAEMON 'false'; set -gx NX_NO_CLOUD 'true'; set -gx AGENT_DIRECTOR_SLOT 'mbp-worker-1'; set -e ${KEYS} 2>/dev/null; test "$GIT_CONFIG_VALUE_0" = no-push://agent-director; and ${PRINT}`,
    );
  });

  it('[ADEV-05] a single quote is escaped for each shell', () => {
    expect(shellQuote("it's", 'posix')).toBe("'it'\\''s'");
    expect(shellQuote("a\\b'c", 'fish')).toBe("'a\\\\b\\'c'");
    expect(shellQuote('', 'posix')).toBe("''");
  });

  it('[ADEV-06] the key variables of all four harnesses come once, then the two tokens', () => {
    const names = keyVariablesOf(fakeHarnesses(CLAUDE_SEEDS));
    expect(names.join(' ')).toBe(KEYS);
    expect(new Set(names).size).toBe(names.length);
    const doubled = keyVariablesOf(
      fakeHarnesses(CLAUDE_SEEDS).map((harness) => ({
        ...harness,
        auth: { ...harness.auth, keyVariables: ['GH_TOKEN'] },
      })),
    );
    expect(doubled).toStrictEqual(['GH_TOKEN', 'GITHUB_TOKEN', ...deniedNamesOf(CLAUDE_DENIED)]);
  });

  it('[ADEV-07] the model proof needs a matching line that holds the model id', () => {
    const proof = withClaude(/claude/u);
    expect(
      provesModel('welcome\n  ▘▘ ▝▝  claude-sonnet-5-5 · Claude Max\n', proof, 'claude-sonnet-5-5'),
    ).toBe(true);
    expect(
      provesModel('claude --model other\nsonnet-5-5 elsewhere', proof, 'claude-sonnet-5-5'),
    ).toBe(false);
    expect(provesModel('opencode glm-5 ready', withClaude(/opencode/u), 'openrouter/glm-5')).toBe(
      true,
    );
    expect(provesModel('CLAUDE-SONNET-5-5 claude', proof, 'claude-sonnet-5-5')).toBe(true);
  });

  it('[ADEV-11] the echo of the start command in the shell is no proof, because it holds the model id before the harness drew anything', () => {
    const echo = '% claude --model claude-sonnet-5-5 --permission-mode bypassPermissions -n slot';
    const any = withClaude(/\S/u);
    expect(provesModel(echo, any, 'claude-sonnet-5-5')).toBe(false);
    expect(
      provesModel('% codex -m gpt-6-luna -c model_reasoning_effort=high', any, 'gpt-6-luna'),
    ).toBe(false);
    expect(provesModel('% grok --model=grok-5 --always-approve', any, 'grok-5')).toBe(false);
    expect(provesModel(`${echo}\nclaude-sonnet-5-5 · Claude Max`, any, 'claude-sonnet-5-5')).toBe(
      true,
    );
  });

  it('[ADEV-14] the echo of the quoted harness line is no proof, in a posix or a fish quoting, in one line or wrapped (invalid)', () => {
    const any = withClaude(/\S/u);
    const posix = "'codex' '--no-daemon' '-m' 'gpt-6-luna' '-c' 'model_reasoning_effort=high'";
    expect(provesModel(posix, any, 'gpt-6-luna')).toBe(false);
    expect(provesModel("'claude' '--model' 'claude-sonnet-5-5'", any, 'claude-sonnet-5-5')).toBe(
      false,
    );
    expect(provesModel("% 'grok' '--model=grok-5' '--always-approve'", any, 'grok-5')).toBe(false);
    expect(provesModel("'--no-daemon' '-m'\n'gpt-6-luna' '-c'", any, 'gpt-6-luna')).toBe(false);
    expect(
      provesModel(`${posix}\nmodel:     gpt-6-luna   /model to change`, any, 'gpt-6-luna'),
    ).toBe(true);
  });

  it('[ADEV-12] the model line of a harness that writes the display name of the model is a proof', () => {
    const any = withClaude(/\S/u);
    expect(provesModel('Sonnet 5.5 · Claude Max', any, 'claude-sonnet-5-5')).toBe(true);
    expect(provesModel('model:     gpt-6-luna   /model to change', any, 'gpt-6-luna')).toBe(true);
    expect(provesModel('Sonnet 4.5 · Claude Max', any, 'claude-sonnet-5-5')).toBe(false);
    expect(provesModel('Sonnet 5.55 · Claude Max', any, 'claude-sonnet-5-5')).toBe(false);
    expect(provesModel('Opus 5.5 · Claude Max', any, 'claude-sonnet-5-5')).toBe(false);
  });

  it('[ADEV-13] a line with a flag that is not followed by the model id may still prove the model', () => {
    const any = withClaude(/\S/u);
    expect(provesModel('--verbose on | claude-sonnet-5-5 ready', any, 'claude-sonnet-5-5')).toBe(
      true,
    );
    expect(provesModel('model glm-5 --effort high', any, 'openrouter/glm-5')).toBe(true);
  });

  it('[ADEV-08] a missing proof pattern proves nothing, and a pattern with the flag g does not carry state', () => {
    expect(provesModel('claude claude-sonnet-5-5', undefined, 'claude-sonnet-5-5')).toBe(false);
    const sticky = withClaude(/claude/gu);
    expect(provesModel('claude claude-sonnet-5-5', sticky, 'claude-sonnet-5-5')).toBe(true);
    expect(provesModel('claude claude-sonnet-5-5', sticky, 'claude-sonnet-5-5')).toBe(true);
    expect(provesModel('', withClaude(/claude/u), 'claude-sonnet-5-5')).toBe(false);
  });

  it('[ADEV-09] the try helper gives a value or the typed failure, and a defect stays a defect', async () => {
    const good = await tried(valueOp(5))({});
    expect(good).toStrictEqual(ok({ ok: true, value: 5 }));
    const error = new CoreError({ message: 'no', code: 'failed' });
    const bad = await tried(async () => Promise.resolve({ kind: 'failure', error }))({});
    expect(bad).toStrictEqual(ok({ ok: false, error }));
    const boom = await settle(tried(async () => Promise.reject(new Error('boom'))))({});
    expect(boom.kind === 'ok' ? boom.value.kind : 'none').toBe('defect');
  });

  it('[ADEV-10] a fish line with guard false has no push guard, so a job pane keeps git push (valid)', () => {
    const line = envLine({
      env: claudeEnv(),
      unset: [],
      nonce: 'n1',
      shell: 'fish',
      guard: false,
    });
    expect(line).not.toContain('test "$GIT_CONFIG_VALUE_0"');
    expect(line.endsWith(`; and ${PRINT}`)).toBe(true);
  });

  it('[ADEV-15] jobSessionEnv sets the cache, the slot, the job variable and the harness start env in that order and no gh or git guard (valid)', () => {
    const env = jobSessionEnv({
      nxCache: NX_CACHE,
      slot: 'mbp-sweep',
      job: 'sweep',
      model: 'm',
      harness: harnessOf('claude'),
    });
    expect(Object.entries(env)).toStrictEqual([
      ['NX_CACHE_DIRECTORY', NX_CACHE],
      ['NX_DAEMON', 'false'],
      ['NX_NO_CLOUD', 'true'],
      ['AGENT_DIRECTOR_SLOT', 'mbp-sweep'],
      [JOB_VARIABLE, 'sweep'],
    ]);
    expect(JOB_VARIABLE).toBe('AGENT_DIRECTOR_JOB');
    expect(Object.isFrozen(env)).toBe(true);
    const opencode = jobSessionEnv({
      nxCache: NX_CACHE,
      slot: 'mbp-watch',
      job: 'watch',
      model: 'zai/glm-5',
      harness: harnessOf('opencode'),
    });
    expect(opencode['AGENT_DIRECTOR_JOB']).toBe('watch');
    expect(opencode['OPENCODE_CONFIG_CONTENT']).toBe(JSON.stringify({ model: 'zai/glm-5' }));
  });

  it('[ADEV-16] jobUnset lists each key variable and each denied name once, sorted, and duplicates of two harnesses collapse (invalid input: duplicates)', () => {
    const unset = jobUnset([harnessOf('claude'), harnessOf('claude'), harnessOf('codex')]);
    expect(unset).toStrictEqual([...new Set(unset)].toSorted());
    expect(unset).toContain('ANTHROPIC_API_KEY');
    expect(unset).toContain('CODEX_API_KEY');
    for (const name of deniedNamesOf(CLAUDE_DENIED)) expect(unset).toContain(name);
    expect(unset).not.toContain('GH_TOKEN');
  });

  it('[ADEV-17] jobUnset of no harness holds only the denied names, sorted (exceptional)', () => {
    expect(jobUnset([])).toStrictEqual([...deniedNamesOf()].toSorted());
  });

  it('[ADEV-18] provesModel strips the prefixes of the proof: Sonnet 4.5 proves claude-sonnet-4-5 with the prefix claude-, does not without it, and no proof proves nothing (valid, invalid, exceptional)', () => {
    const screen = 'Sonnet 4.5 · Claude Max';
    expect(provesModel(screen, { line: /\S/u, prefixes: ['claude-'] }, 'claude-sonnet-4-5')).toBe(
      true,
    );
    expect(provesModel(screen, { line: /\S/u, prefixes: [] }, 'claude-sonnet-4-5')).toBe(false);
    expect(provesModel(screen, undefined, 'claude-sonnet-4-5')).toBe(false);
  });
  it('[ADEV-19] the posix env file holds one export, the unset and the push guard test, each part chained to the next with &&, and no print (valid)', () => {
    const text = envFileText({
      env: claudeEnv(),
      unset: keyVariablesOf(fakeHarnesses(CLAUDE_SEEDS)),
      nonce: 'n1',
      shell: 'posix',
    });
    expect(text).toBe(
      `export GH_CONFIG_DIR='${HOME}/gh-empty' GH_PROMPT_DISABLED='1' GIT_CONFIG_COUNT='1' GIT_CONFIG_KEY_0='remote.origin.pushurl' GIT_CONFIG_VALUE_0='no-push://agent-director' NX_CACHE_DIRECTORY='${NX_CACHE}' NX_DAEMON='false' NX_NO_CLOUD='true' AGENT_DIRECTOR_SLOT='mbp-worker-1' &&\nunset ${KEYS} &&\n${GUARD}\n`,
    );
    expect(text).not.toContain('printf');
  });

  it('[ADEV-20] the fish env file ends with the push guard test, so that source returns its status, and a job file has no guard (valid)', () => {
    const base = { env: claudeEnv(), unset: ['A_KEY'], nonce: 'n1', shell: 'fish' as const };
    const guarded = envFileText(base).trimEnd().split('\n');
    expect(guarded.at(-1)).toBe('test "$GIT_CONFIG_VALUE_0" = no-push://agent-director');
    expect(guarded.at(-2)).toBe('set -e A_KEY 2>/dev/null');
    expect(guarded[0]).toBe(`set -gx GH_CONFIG_DIR '${HOME}/gh-empty'`);
    const job = envFileText({ ...base, guard: false })
      .trimEnd()
      .split('\n');
    expect(job.at(-1)).toBe('set -e A_KEY 2>/dev/null');
  });

  it('[ADEV-21] the file has the same content as the long line, joined by newlines, for both shells (valid)', () => {
    const unset = keyVariablesOf(fakeHarnesses(CLAUDE_SEEDS));
    const posix = { env: claudeEnv(), unset, nonce: 'n1', shell: 'posix' as const };
    expect(envLine(posix)).toBe(
      `${envFileText(posix).trimEnd().replaceAll(' &&\n', ' && ')} && ${PRINT}`,
    );
    const fish = { ...posix, shell: 'fish' as const };
    expect(envLine(fish)).toBe(
      `${envFileText(fish).trimEnd().replaceAll('\n', '; ')}; and ${PRINT}`,
    );
  });

  it('[ADEV-22] the short line sources the quoted file and prints the nonce proof as before, in posix and in fish (valid)', () => {
    expect(sourceLine({ file: '/runs/a/session-env.sh', nonce: 'n1', shell: 'posix' })).toBe(
      `. '/runs/a/session-env.sh' && ${PRINT}`,
    );
    expect(sourceLine({ file: '/runs/a/session-env.fish', nonce: 'n1', shell: 'fish' })).toBe(
      `source '/runs/a/session-env.fish'; and ${PRINT}`,
    );
  });

  it('[ADEV-23] a path with a quote and a space is quoted by shellQuote in the short line, and a real sh sources it (exceptional)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), "it's here "));
    const file = path.join(dir, 'session-env.sh');
    const text = envFileText({
      env: { AD_PROBE: "it's" },
      unset: ['AD_DROP'],
      nonce: 'n1',
      shell: 'posix',
      guard: false,
    });
    writeFileSync(file, text);
    const line = sourceLine({ file, nonce: 'n1', shell: 'posix' });
    expect(line.startsWith(`. '${path.join(dir).replaceAll("'", "'\\''")}`)).toBe(true);
    const out = execFileSync(
      '/bin/sh',
      ['-c', `${line} && printenv AD_PROBE && printenv AD_DROP || true`],
      {
        env: { PATH: process.env['PATH'] ?? '', AD_DROP: 'x' },
        encoding: 'utf8',
      },
    );
    expect(out).toBe("ad-env-ok-n1\nit's\n");
    rmSync(dir, { recursive: true });
  });

  it('[ADEV-24] the env file of a slot is session-env/<slot>.sh for posix and .fish for fish under the home, a slot name that is not a plain name has no file, and a file that does not exist makes the short line print no proof (invalid)', () => {
    expect(envFileOf({ home: '/h', slot: 'mbp-worker-1', shell: 'posix' })).toBe(
      '/h/session-env/mbp-worker-1.sh',
    );
    expect(envFileOf({ home: '/h', slot: 'mbp-worker-1', shell: 'fish' })).toBe(
      '/h/session-env/mbp-worker-1.fish',
    );
    for (const slot of ['../x', 'a/b', '', 'Up', '-a', 'a b']) {
      expect(envFileOf({ home: '/h', slot, shell: 'posix' })).toBeUndefined();
    }
    const line = sourceLine({ file: '/nowhere/session-env.sh', nonce: 'n1', shell: 'posix' });
    const run = spawnSync('/bin/sh', ['-c', line], { encoding: 'utf8' });
    expect(run.stdout).toBe('');
    expect(run.status).not.toBe(0);
  });

  it('[ADEV-25] in bash, zsh and sh a readonly variable in the export list stops the proof, and the same file with no failing part prints it (invalid, valid)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ad-env-'));
    const file = path.join(dir, 'session-env.sh');
    const base = { unset: ['AD_TOKEN'], nonce: 'n1', shell: 'posix' as const };
    const guard = { GIT_CONFIG_VALUE_0: 'no-push://agent-director' };
    for (const shell of ['/bin/bash', '/bin/zsh', '/bin/sh']) {
      if (!existsSync(shell)) continue;
      const line = sourceLine({ file, nonce: 'n1', shell: 'posix' });
      writeFileSync(
        file,
        envFileText({ ...base, env: { AD_A: '1', AD_RO: '2', AD_B: '3', ...guard } }),
      );
      const refused = spawnSync(shell, ['-c', `readonly AD_RO=0; ${line}`], { encoding: 'utf8' });
      expect(refused.stdout).toBe('');
      expect(refused.status).not.toBe(0);
      const sound = spawnSync(shell, ['-c', line], { encoding: 'utf8' });
      expect(sound.stdout).toBe('ad-env-ok-n1\n');
      expect(sound.status).toBe(0);
    }
    rmSync(dir, { recursive: true });
  });

  it('[ADEV-26] in bash, zsh and sh a push guard that does not hold stops the proof, and a job file with no guard needs none (invalid, exceptional)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ad-env-'));
    const file = path.join(dir, 'session-env.sh');
    const base = { unset: [], nonce: 'n1', shell: 'posix' as const };
    for (const shell of ['/bin/bash', '/bin/zsh', '/bin/sh']) {
      if (!existsSync(shell)) continue;
      const line = sourceLine({ file, nonce: 'n1', shell: 'posix' });
      writeFileSync(file, envFileText({ ...base, env: { GIT_CONFIG_VALUE_0: 'origin' } }));
      const open = spawnSync(shell, ['-c', line], { encoding: 'utf8' });
      expect(open.stdout).toBe('');
      writeFileSync(file, envFileText({ ...base, env: { AD_A: '1' }, guard: false }));
      const job = spawnSync(shell, ['-c', line], { encoding: 'utf8' });
      expect(job.stdout).toBe('ad-env-ok-n1\n');
    }
    rmSync(dir, { recursive: true });
  });
  it('[ADEV-27] a family name is proven by the screen of its family and by no echo of the start command, and another family is no proof (valid, invalid, exceptional)', () => {
    const proof = withClaude(/\S/u);
    expect(provesModel('welcome\n  Opus 5.5 · Claude Max\n', proof, 'opus')).toBe(true);
    expect(provesModel('welcome\n  claude-opus-5-5 · Claude Max\n', proof, 'opus')).toBe(true);
    expect(
      provesModel('% claude --model opus --permission-mode bypassPermissions', proof, 'opus'),
    ).toBe(false);
    expect(provesModel("'claude' '--model' 'opus'", proof, 'opus')).toBe(false);
    expect(provesModel('welcome\n  Sonnet 5.5 · Claude Max\n', proof, 'opus')).toBe(false);
    expect(provesModel('welcome\n  Opus 5.5 · Claude Max\n', proof, 'claude-opus-5-5')).toBe(true);
  });
});
