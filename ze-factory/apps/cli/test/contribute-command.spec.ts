import { describe, expect, it } from '@rstest/core';
import { parseCommand } from '../src/contribute-command.ts';

describe('contribute command: Given machine options, When parsing, Then setup and supervisor commands cannot mix', () => {
  it('keeps configuration and distinguishes an omitted target from explicit tools', () => {
    for (const mode of [
      'doctor',
      'install',
      'update',
      'labels',
      'sync-labels',
      'migrate-labels',
      'apply-label-migration',
      'undo-label-migration',
    ]) {
      expect(parseCommand(['--config', 'config.json', `--${mode}`])).toMatchObject({
        kind: 'ok',
        value: { mode, targets: [], flags: { config: 'config.json' } },
      });
    }
    expect(parseCommand(['--apply-label-migration', '--resolutions', 'round-2'])).toMatchObject({
      kind: 'ok',
      value: { resolutions: 'round-2' },
    });
    expect(parseCommand(['--install', 'hc,codex', '--config=file'])).toMatchObject({
      kind: 'ok',
      value: { mode: 'install', targets: ['hc', 'codex'], flags: { config: 'file' } },
    });
    expect(parseCommand(['--update', 'herdr'])).toMatchObject({
      kind: 'ok',
      value: { targets: ['herdr'] },
    });
  });

  it('rejects invalid requests before any probe or installation', () => {
    for (const args of [
      ['--labels', '--sync-labels'],
      ['--labels', '--resolutions', 'round'],
      ['--migrate-labels', '--resolutions', '../outside'],
      ['--migrate-labels', '--resolutions', 'first', '--resolutions', 'second'],
      ['--apply-label-migration', '--migrate-labels'],
      ['--undo-label-migration', '--once'],
      ['--apply-label-migration', 'all'],
      ['--sync-labels', 'extra'],
      ['--sync-labels', '--dry-run'],
      ['--install', 'all'],
      ['--update', 'hc,hc'],
      ['--install', 'hc,'],
      ['--doctor', 'codex'],
      ['--doctor', '--report'],
      ['--install', '--update'],
      ['--update', '--update'],
      ['--install', '--once'],
      ['--install', '--config'],
      ['--install', '--stop'],
      ['--install', 'codex', 'hc'],
      ['--install', 'codex;other'],
      ['--install', ''],
      ['--update', '--', '--install'],
    ])
      expect(parseCommand(args).kind, args.join(' ')).toBe('failure');
  });

  it('keeps normal starts, direct modes and option values on the existing grammar', () => {
    for (const args of [
      [],
      ['--setup'],
      ['--login', 'claude'],
      ['--dry-run'],
      ['--help'],
      ['--config=--doctor'],
    ])
      expect(parseCommand(args)).toMatchObject({ kind: 'ok', value: { mode: 'start' } });
    expect(parseCommand(['--unknown']).kind).toBe('failure');
  });
});
