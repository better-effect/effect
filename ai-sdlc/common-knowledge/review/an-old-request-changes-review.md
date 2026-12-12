# An old "Request changes" review

. When the code reviewer posts `VERDICT: APPROVED` and a formal "Request changes" review of an older commit still stands, the reviewer dismisses it before the merge-ready checks. A review of the head commit is never dismissed.

  ```sh
  gh api --paginate repos/better-effect/effect/pulls/<pr>/reviews --jq '.[] | select(.state == "CHANGES_REQUESTED" and.commit_id != "<head sha>") |.id'
  gh api -X PUT repos/better-effect/effect/pulls/<pr>/reviews/<review id>/dismissals -f event=DISMISS -f message="superseded by VERDICT: APPROVED ROUND <n> at <sha>"
  ```
