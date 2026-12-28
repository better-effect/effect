import { describe, expect, it } from '@rstest/core';
import { heldAtOf, heldOf, isPacingMember, mayOf, sharedOf, watchedOf } from '../src/index.ts';
import type { TrackerPacing } from '../src/index.ts';

interface Reads {
  readonly issue: () => string;
  readonly comments: () => string;
}

function reads(tag: string): Reads {
  return { issue: () => `${tag}-issue`, comments: () => `${tag}-comments` };
}

describe('the may view of a tracker port: unit tests generated from this BDD description: Given a port that may carry a may view next to its methods, When a caller of a low-value poll asks for the may view, Then it gets the view when the view has every method of the port, and the port itself when there is no view or the view lacks a method', () => {
  it('[GHP-01] a port with a full may view gives the view (valid)', () => {
    const port = { ...reads('must'), may: reads('may') };
    expect(mayOf(port).issue()).toBe('may-issue');
    expect(mayOf(port).comments()).toBe('may-comments');
  });

  it('[GHP-02] a port with no may view, such as a fake of a test, gives the port itself (valid)', () => {
    const port = reads('must');
    expect(mayOf(port)).toBe(port);
  });

  it('[GHP-03] a may view that lacks a method or is no object gives the port itself (invalid)', () => {
    const partial = { ...reads('must'), may: { issue: () => 'may-issue' } };
    expect(mayOf(partial)).toBe(partial);
    const broken = { ...reads('must'), may: 'not a view' };
    expect(mayOf(broken)).toBe(broken);
    const empty = { ...reads('must'), may: null };
    expect(mayOf(empty)).toBe(empty);
  });

  it('[GHP-04] a narrow pick of the port still gets the view of the full port (exceptional)', () => {
    const port = { ...reads('must'), budget: () => undefined, may: reads('may') };
    const narrow: Pick<Reads, 'issue'> & { readonly may?: unknown } = port;
    expect(mayOf(narrow).issue()).toBe('may-issue');
  });

  it('[GHP-05] a port that also holds data, such as the call list of a fake, still gets the view (valid)', () => {
    const port = { ...reads('must'), calls: [1, 2], may: reads('may') };
    expect(mayOf(port).issue()).toBe('may-issue');
  });
});

describe('the shared view of a tracker port: unit tests generated from this BDD description: Given a port that may carry a shared view next to its methods and its may view, When a reader that can use an answer read moments ago asks for the shared view, Then it gets the view when the view has every method of the port, and the port itself when there is no view or the view lacks a method', () => {
  it('[SHR-01] a port with a full shared view gives the view, and the may view stays apart (valid)', () => {
    const port = { ...reads('must'), may: reads('may'), shared: reads('shared') };
    expect(sharedOf(port).issue()).toBe('shared-issue');
    expect(mayOf(port).issue()).toBe('may-issue');
  });

  it('[SHR-02] a port with no shared view gives the port itself (valid)', () => {
    const port = { ...reads('must'), may: reads('may') };
    expect(sharedOf(port)).toBe(port);
  });

  it('[SHR-03] a shared view that lacks a method or is no object gives the port itself (invalid)', () => {
    const partial = { ...reads('must'), shared: { comments: () => 'shared-comments' } };
    expect(sharedOf(partial)).toBe(partial);
    const broken = { ...reads('must'), shared: 7 };
    expect(sharedOf(broken)).toBe(broken);
  });

  it('[SHR-04] a shared view with no may view or budget still counts as full (exceptional)', () => {
    const port = {
      ...reads('must'),
      budget: () => undefined,
      may: reads('may'),
      shared: reads('shared'),
    };
    expect(sharedOf(port).comments()).toBe('shared-comments');
  });
});

describe('the held view of a tracker port: unit tests generated from this BDD description: Given a port that may carry a held view next to its shared view, its may view and its held read, When the beat asks for the held view, Then it gets the view when the view has every method of the port, and the port itself when there is no view or the view lacks a method', () => {
  it('[SHR-17] a port with a full held view gives it, and the held read does not count as a missing method (valid)', () => {
    const port = {
      ...reads('must'),
      first: reads('first'),
      shared: reads('shared'),
      held: reads('held'),
      heldItems: () => 'snapshot',
    };
    expect(heldOf(port).comments()).toBe('held-comments');
    expect(sharedOf(port).comments()).toBe('shared-comments');
  });

  it('[SHR-18] a port with no held view gives the port itself (invalid)', () => {
    const port = { ...reads('must'), shared: reads('shared') };
    expect(heldOf(port)).toBe(port);
  });

  it('[SHR-19] a held view that is no object gives the port itself (exceptional)', () => {
    const port = { ...reads('must'), held: undefined };
    expect(heldOf(port)).toBe(port);
  });

  it('[SHR-20] the time of the held comments comes from the port, a port with none or a broken one gives no time (valid, invalid)', () => {
    const port = { ...reads('must'), held: reads('held'), heldAt: (n: number) => n * 2 };
    expect(heldAtOf(port, 21)).toBe(42);
    expect(heldOf(port).comments()).toBe('held-comments');
    expect(heldAtOf(reads('must'), 21)).toBeUndefined();
    expect(heldAtOf({ heldAt: 7 }, 21)).toBeUndefined();
  });
});

describe('the watched view of a tracker port: unit tests generated from this BDD description: Given a port that may carry a watched view of the change feed, When a reader that may take an unchanged answer asks for it, Then it gets the watched view, or the shared view when there is none or it lacks a method, or the port itself', () => {
  it('[SHR-21] a port with a full watched view gives it (valid)', () => {
    const port = { ...reads('must'), shared: reads('shared'), watched: reads('watched') };
    expect(watchedOf(port).issue()).toBe('watched-issue');
    expect(sharedOf(port).issue()).toBe('shared-issue');
  });

  it('[SHR-22] a watched view that lacks a method gives the shared view (invalid)', () => {
    const port = { ...reads('must'), shared: reads('shared'), watched: { issue: () => 'x' } };
    expect(watchedOf(port).issue()).toBe('shared-issue');
  });

  it('[SHR-23] a port with no view gives itself (exceptional)', () => {
    const port = reads('must');
    expect(watchedOf(port)).toBe(port);
  });
});

const PACING: Readonly<Record<keyof TrackerPacing, true>> = {
  may: true,
  first: true,
  shared: true,
  watched: true,
  held: true,
  heldAt: true,
  budget: true,
  laneReport: true,
  heldItems: true,
  prefetch: true,
  flush: true,
  ghRead: true,
  pausedUntil: true,
  pauseUntil: true,
  ciRuns: true,
  ciTexts: true,
  changes: true,
};

describe('the names of the optional members of a tracker port', () => {
  it('[GHP-06] every optional member of the port is a pacing member (valid)', () => {
    const names = Object.keys(PACING);
    expect(names.filter((name) => isPacingMember(name))).toStrictEqual(names);
  });

  it('[GHP-07] a method, an unknown name and a name that every object has are no pacing members (invalid)', () => {
    const names = [
      'issue',
      'heldIssue',
      'comments',
      'Flush',
      'unknown',
      '',
      'toString',
      'constructor',
      '__proto__',
    ];
    expect(names.filter((name) => isPacingMember(name))).toStrictEqual([]);
  });
});
