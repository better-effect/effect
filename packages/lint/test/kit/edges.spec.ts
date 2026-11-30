/*
Feature: Edge files
  As a rule author of the boundary rules
  I want one definition of which files and imports are edges
  So that require-abandon-after, unwrap-at-edges, suggest-extract and the recipe rules agree

  Scenario: defaults
    Given the shipped defaults
    Then the edge directories are ['airlocks']
    And the hard-deadline edges are airlocks/lambda, airlocks/workers and airlocks/main

  Scenario: file inside an edge directory
    Given /repo/airlocks/x.ts with cwd /repo
    Then isEdgeFile is true for the dirs ['airlocks']

  Scenario: nested monorepo path
    Given packages/app/airlocks/x.ts
    Then isEdgeFile is true

  Scenario: multi-segment directory sequence
    Given the dirs ['airlocks/lambda'] and the files airlocks/lambda/a.ts and airlocks/other/a.ts
    Then the first is an edge and the second is not

  Scenario: Windows separators
    Given C:\repo\airlocks\x.ts with cwd C:\repo
    Then isEdgeFile is true

  Scenario: a file that only shares the name
    Given src/airlocks.ts and src/my-airlocks/x.ts
    Then neither is an edge, because a segment must match exactly

  Scenario: the path above the project does not count
    Given /home/airlocks/proj/src/a.ts with cwd /home/airlocks/proj
    Then isEdgeFile is false

  Scenario: no directories configured
    Given an empty dirs list
    Then isEdgeFile is false for every file

  Scenario: module match is extension insensitive
    Given the modules ['airlocks/lambda']
    Then airlocks/lambda.ts, airlocks/lambda.js, airlocks/lambda.mts and airlocks/lambda match
    And airlocks/lambda/index.ts, airlocks/lambdas.ts and src/airlocks/lambda.ts do not

  Scenario: module match for an absolute file name
    Given /repo/airlocks/main.ts with cwd /repo
    Then matchesModule with ['airlocks/main'] is true

  Scenario: edge import specifiers
    Given ../airlocks/x.ts, ./airlocks, @app/airlocks/x and ../../airlocks/lambda.js
    Then isEdgeImport is true for each
    And airlocks-extra, ./my-airlocks/x, 'react' and an empty string are not edge imports

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_EDGE_DIRS,
  DEFAULT_HARD_DEADLINE_EDGES,
  isEdgeFile,
  isEdgeImport,
  matchesModule,
} from '../../src/kit/edges.ts';

describe('defaults', () => {
  it('names the edge directory and the hard-deadline edges', () => {
    expect(DEFAULT_EDGE_DIRS).toEqual(['airlocks']);
    expect(DEFAULT_HARD_DEADLINE_EDGES).toEqual([
      'airlocks/lambda',
      'airlocks/workers',
      'airlocks/main',
    ]);
  });
});

describe('isEdgeFile', () => {
  const dirs = DEFAULT_EDGE_DIRS;

  it('is true inside an edge directory', () => {
    expect(isEdgeFile('/repo/airlocks/x.ts', '/repo', dirs)).toBe(true);
  });

  it('is true for a nested monorepo path', () => {
    expect(isEdgeFile('/repo/packages/app/airlocks/x.ts', '/repo', dirs)).toBe(true);
    expect(isEdgeFile('packages/app/airlocks/x.ts', '/repo', dirs)).toBe(true);
  });

  it('matches a multi-segment directory sequence', () => {
    expect(isEdgeFile('airlocks/lambda/a.ts', '/repo', ['airlocks/lambda'])).toBe(true);
    expect(isEdgeFile('airlocks/other/a.ts', '/repo', ['airlocks/lambda'])).toBe(false);
  });

  it('handles Windows separators', () => {
    expect(isEdgeFile('C:\\repo\\airlocks\\x.ts', 'C:\\repo', dirs)).toBe(true);
  });

  it('requires a whole directory segment', () => {
    expect(isEdgeFile('src/airlocks.ts', '/repo', dirs)).toBe(false);
    expect(isEdgeFile('src/my-airlocks/x.ts', '/repo', dirs)).toBe(false);
  });

  it('ignores path segments above the project root', () => {
    expect(isEdgeFile('/home/airlocks/proj/src/a.ts', '/home/airlocks/proj', dirs)).toBe(false);
  });

  it('is false when no directory is configured', () => {
    expect(isEdgeFile('/repo/airlocks/x.ts', '/repo', [])).toBe(false);
  });
});

describe('matchesModule', () => {
  const modules = ['airlocks/lambda'];

  it('ignores the extension', () => {
    for (const file of [
      'airlocks/lambda.ts',
      'airlocks/lambda.js',
      'airlocks/lambda.mts',
      'airlocks/lambda',
    ]) {
      expect(matchesModule(file, '/repo', modules)).toBe(true);
    }
  });

  it('rejects other paths', () => {
    for (const file of [
      'airlocks/lambda/index.ts',
      'airlocks/lambdas.ts',
      'src/airlocks/lambda.ts',
    ]) {
      expect(matchesModule(file, '/repo', modules)).toBe(false);
    }
  });

  it('resolves an absolute file name against cwd', () => {
    expect(matchesModule('/repo/airlocks/main.ts', '/repo', ['airlocks/main'])).toBe(true);
  });

  it('is false for an empty module list', () => {
    expect(matchesModule('airlocks/main.ts', '/repo', [])).toBe(false);
  });
});

describe('isEdgeImport', () => {
  it('is true for relative and alias specifiers with an edge segment', () => {
    for (const source of [
      '../airlocks/x.ts',
      './airlocks',
      '@app/airlocks/x',
      '../../airlocks/lambda.js',
    ]) {
      expect(isEdgeImport(source, DEFAULT_EDGE_DIRS)).toBe(true);
    }
  });

  it('is false otherwise', () => {
    for (const source of ['airlocks-extra', './my-airlocks/x', 'react', '']) {
      expect(isEdgeImport(source, DEFAULT_EDGE_DIRS)).toBe(false);
    }
  });
});
