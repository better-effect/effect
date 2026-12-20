import { describe, expect, it } from '@rstest/core';
import {
  isNotFound,
  isShellName,
  ownedBy,
  SHELL_NAMES,
} from '../agent-director/src/host-vocabulary.ts';

describe('host vocabulary: unit tests generated from this BDD description: Given the words of a session host that no harness and no host program changes, When a code, a program name or the labels of a terminal are asked, Then not_found and finished mean the terminal is gone and no other code does (ADHV-01, ADHV-02), a shell name is read through a leading dash and a folder and an empty name is no shell (ADHV-03), and only the label pair ad with agent-director marks a terminal as ours (ADHV-04)', () => {
  it('[ADHV-01] isNotFound is true for not_found and finished (valid)', () => {
    expect(isNotFound('not_found')).toBe(true);
    expect(isNotFound('finished')).toBe(true);
  });

  it('[ADHV-02] isNotFound is false for failed, blocked and the empty code (invalid)', () => {
    expect(isNotFound('failed')).toBe(false);
    expect(isNotFound('blocked')).toBe(false);
    expect(isNotFound('')).toBe(false);
  });

  it('[ADHV-03] isShellName handles -zsh, /bin/fish, an empty name and a name made only of slashes, and each listed shell is a shell once (exceptional)', () => {
    expect(isShellName('-zsh')).toBe(true);
    expect(isShellName('/bin/fish')).toBe(true);
    expect(isShellName('')).toBe(false);
    expect(isShellName('/')).toBe(false);
    expect(isShellName('///')).toBe(false);
    expect(isShellName('node')).toBe(false);
    expect(SHELL_NAMES.every((name) => isShellName(name))).toBe(true);
    expect(new Set(SHELL_NAMES).size).toBe(SHELL_NAMES.length);
  });

  it('[ADHV-04] ownedBy is true only for the label pair ad with agent-director (valid, invalid)', () => {
    expect(ownedBy({ ad: 'agent-director' })).toBe(true);
    expect(ownedBy({ ad: 'agent-director', 'ad-slot': 's1' })).toBe(true);
    expect(ownedBy({ ad: 'someone-else' })).toBe(false);
    expect(ownedBy({ 'ad-slot': 's1' })).toBe(false);
    expect(ownedBy({})).toBe(false);
  });
});
