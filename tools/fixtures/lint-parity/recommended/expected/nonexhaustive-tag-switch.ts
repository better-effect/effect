type NotFound = { readonly _tag: 'NotFound'; readonly id: string };
type Gone = { readonly _tag: 'Gone'; readonly id: string };
type Failure = NotFound | Gone;

export function label(e: Failure): string {
  switch (e._tag) {
    case 'NotFound':
      return `missing ${e.id}`;
    case 'Gone':
      return `gone ${e.id}`;
    default:
      return e satisfies never;
  }
}
