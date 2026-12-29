import { describe, expect, it } from '@rstest/core';
import { isQuestionOpen } from '../src/open-question.ts';
import { QUESTION_5102, QUESTION_5129 } from './fixtures/event-issues.ts';

const at = (hour: number, body: string, trusted = true) => ({
  id: hour,
  url: '',
  author: 'octo',
  createdAt: `2026-12-27T${String(hour).padStart(2, '0')}:00:00Z`,
  updatedAt: '2026-12-27T00:00:00Z',
  body,
  trusted,
});
const ANSWER = 'ANSWER (owner, 27 Dec): yes';

describe('open question: unit tests generated from this BDD description: Given the comments of an issue, When the job asks for an open question, Then only a marker of a trusted author opens or closes one', () => {
  it('[CFQ-01] no question marker is not open (valid)', () => {
    expect(isQuestionOpen([])).toBe(false);
    expect(isQuestionOpen([at(1, 'a note'), at(2, ANSWER)])).toBe(false);
  });

  it('[CFQ-02] the question forms with no answer are open (valid)', () => {
    for (const body of [QUESTION_5102, QUESTION_5129, 'QUESTION one', 'NEEDS-HUMAN two']) {
      expect(isQuestionOpen([at(1, body)])).toBe(true);
    }
  });

  it('[CFQ-03] a newer ANSWER or SETTLED line closes the question (valid)', () => {
    expect(isQuestionOpen([at(1, QUESTION_5102), at(2, ANSWER)])).toBe(false);
    expect(isQuestionOpen([at(1, QUESTION_5102), at(2, 'SETTLED by DL-1')])).toBe(false);
  });

  it('[CFQ-04] a question after the newest answer, and one at the same time, is open (valid)', () => {
    expect(isQuestionOpen([at(1, ANSWER), at(2, QUESTION_5102)])).toBe(true);
    expect(isQuestionOpen([at(1, ANSWER), at(1, QUESTION_5102)])).toBe(true);
  });

  it('[CFQ-05] an answer of an author who is not trusted closes nothing, and a question of such an author opens nothing (invalid)', () => {
    expect(isQuestionOpen([at(1, QUESTION_5102), at(2, ANSWER, false)])).toBe(true);
    expect(isQuestionOpen([at(1, QUESTION_5102, false)])).toBe(false);
  });

  it('[CFQ-06] the words inside a comment, and "## Questions", are no marker (invalid)', () => {
    expect(isQuestionOpen([at(1, 'the QUESTION is open'), at(2, '## Questions')])).toBe(false);
  });
});
