import type { IssueRef, IssueSnapshot } from '@better-effect/zf-model';

export const SEARCH_LIMIT = 20;

interface Query {
  readonly state: 'closed' | 'open';
  readonly text: string;
  readonly fields: readonly string[];
  readonly labels: readonly string[];
}

function qualifiersOf(words: readonly string[], prefix: string): readonly string[] {
  return words.filter((word) => word.startsWith(prefix)).map((word) => word.slice(prefix.length));
}

function parse(query: string): Query {
  const phrase = /"([^"]*)"/gu;
  const phrases = [...query.matchAll(phrase)].map((found) => found[1] ?? '');
  const rest = query.replaceAll(phrase, ' ').split(/\s+/u).filter(Boolean);
  const plain = rest.filter((word) => !word.includes(':'));
  const fields = qualifiersOf(rest, 'in:').flatMap((value) => value.split(','));
  return {
    state: rest.includes('is:closed') || rest.includes('state:closed') ? 'closed' : 'open',
    text: [...phrases, plain.join(' ')]
      .filter((part) => part !== '')
      .join(' ')
      .toLowerCase(),
    fields: fields.length === 0 ? ['title'] : fields,
    labels: qualifiersOf(rest, 'label:'),
  };
}

function matches(issue: IssueSnapshot, query: Query): boolean {
  const inTitle = query.fields.includes('title') && issue.title.toLowerCase().includes(query.text);
  const inBody = query.fields.includes('body') && issue.body.toLowerCase().includes(query.text);
  return (
    issue.state === query.state &&
    (inTitle || inBody) &&
    query.labels.every((label) => issue.labels.includes(label))
  );
}

export function searchIssues(issues: readonly IssueSnapshot[], query: string): readonly IssueRef[] {
  const parsed = parse(query);
  return issues
    .filter((issue) => matches(issue, parsed))
    .slice(0, SEARCH_LIMIT)
    .map((issue) => ({
      number: issue.number,
      title: issue.title,
      state: issue.state,
      labels: issue.labels,
    }));
}
