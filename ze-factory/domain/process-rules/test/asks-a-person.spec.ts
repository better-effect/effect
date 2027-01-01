import { describe, expect, it } from '@rstest/core';
import type { TrackerComment } from '@better-effect/zf-model';
import { asksAPerson, newestKeyOf } from '../src/asks-a-person.ts';

const at = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

const said = (minute: number, body: string, trusted = true): TrackerComment => ({
  id: minute,
  url: '',
  author: 'octo',
  createdAt: at(minute),
  updatedAt: at(minute),
  body,
  trusted,
});

const ASKS: readonly string[] = Object.freeze([
  'QUESTION',
  '## Q7: which one?',
  'NEEDS-HUMAN escalation',
  'MODELS DISAGREE: two picks',
  'READY FOR OWNER MERGE sha=abc',
]);

describe('the newest marker of an item: unit tests generated from this BDD description: Given the comments of an item, When a job looks for a marker that asks a person, Then only the newest trusted marker counts', () => {
  it('[ADAP-01] each marker that asks a person asks, also with a run line, a plain text or a stranger after it, and in each order of the list (valid)', () => {
    for (const body of ASKS) {
      const comments = [
        said(1, 'QUEUED sha=abc'),
        said(2, body),
        said(3, 'TRACE worker=w model=m'),
        said(4, 'CLAIM stage=merge worker=w'),
        said(5, 'RELEASED stage=merge worker=w'),
        said(6, 'a plain text'),
        said(7, 'QUEUED sha=abc', false),
      ];
      expect(asksAPerson(newestKeyOf(comments))).toBe(true);
      expect(asksAPerson(newestKeyOf(comments.toReversed()))).toBe(true);
    }
  });

  it('[ADAP-02] another marker or an answer after it, a quote, a stranger and no comment ask nobody (invalid)', () => {
    for (const body of ASKS) {
      for (const later of ['QUEUED sha=abc', 'ANSWER Q7 (owner): A', 'QUEUE EJECTED Unit tests']) {
        expect(asksAPerson(newestKeyOf([said(1, body), said(2, later)]))).toBe(false);
      }
      expect(asksAPerson(newestKeyOf([said(1, body, false)]))).toBe(false);
      expect(asksAPerson(newestKeyOf([said(1, `> ${body}`)]))).toBe(false);
    }
    expect(newestKeyOf([said(1, 'ANSWER Q7 (owner): A')])).toBe('other');
    expect(newestKeyOf([])).toBeUndefined();
    expect(asksAPerson(undefined)).toBe(false);
  });
});
