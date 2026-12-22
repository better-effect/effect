# A sync PR in review

- A sync PR has no plan.
- It changes only `docs/architecture/**` and `docs/api-map/**`.
- Each changed doc matches its Drive export, as the README of that folder describes.
- The PR lists the changed docs and the headings that changed.
- When a review step would send a sync PR back to green, it posts its comment as usual. Then it adds a `comment` effect with the <fact>tracker.markers:sync-return</fact> marker on the tracking issue, and it removes the stage label.
