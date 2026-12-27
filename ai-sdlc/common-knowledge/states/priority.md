# Priority

An issue has one priority. <fact>tracker.labels:priority-hotfix</fact> ranks above P0. It is work that breaks `main` or CI, or that blocks every agent. A person names it, or intake sets it and the sweep comments why. P0 is urgent work only: a person names it, or it breaks `main` or CI. Dogfood work and lint rule work are P1, and so is work that unblocks many other issues. P2 is the default, and an issue without a priority counts as P2. P3 is parked. The naming pass sets P2 on the decisions it files ("file a naming question").
