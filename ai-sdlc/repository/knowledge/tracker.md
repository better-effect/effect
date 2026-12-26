# Tracker rules of this repository

## The labels of a new issue

- The scope label is `scope:<area>`. For a package, the area is its folder name under `packages/`: `scope:lint`, `scope:cli`, `scope:core`, `scope:cache`. For `packages/tools/`, `ze-factory/`, `tools/`, CI and `ai-sdlc/`, it is `scope:tools`. For the docs and the website, it is `scope:docs`. For the sync package, it is `scope:sync`.
- A follow-up takes the scope label of its source issue, unless its files are in another area.
- `scope:tooling` and `scope:lib` are tags of the build tool, not labels. The tracker refuses them.
- The priority label is <fact>tracker.labels:priority-p2</fact>. Two cases take <fact>tracker.labels:priority-p1</fact>: a gate that fails on `origin/main`, and a failed check whose cause is outside the PR.

## Lines in a PR body of this repository

- A file from a move-only split: `EA-04 move-only`.
- A dogfood child: the `DOGFOOD:` line and a link to the first hand-edit commit.
