# Active Context: gh-974

## Open Learnings
- `Form.Autosearch` only shows results after typing, and picks a lone result by itself. The merge dialog uses `Form.Autocomplete` with `onSearchChange`, which opens with suggestions and doesn't filter them again on the client.
- `DialogForm` marks a field required whenever its zod type isn't optional, so the approve form's repository is `optional()`.
- `respondWithApiError` sends a plain `Error`'s message to the browser. A route that calls an upstream by `fetch` passes `responseError: new HttpError(SERVER_ERROR_MESSAGE, 500, requestId)`, as the internal proxy does.

- A full post list is megabytes (each post carries its body, and shipped posts never go away), so the posts page asks for one scope at a time with a label or field selector, open posts first.
- `BadgeState`'s `default` is violet and `pending` is grey; `unknown` is the neutral one.

- Insights count in the browser from every vote: a vote is small, and the API has no query that groups by organization. The votes list is walked up to 10,000; past that the pages say their counts are low.

## Open Decisions
- A submission's organization is whatever the client filled in, so "Feedback they sent" is a pointer, not a verified fact. The page says so.
- A post's body isn't shown: `bodyHTML` is HTML from GitHub, and the page shows the plain-text summary with a link to the issue instead of rendering it.
- A submission's page moved under `submissions/` because a submission's name can be chosen, and one named `posts` would have been shadowed by the posts page.
- The assistant never gets a submission's text unless `SubmissionReview.status.triage` is set and `likelySecurityIssue` isn't (developer's decision). The check that sets it is milo-os/feedback's; until that is deployed every submission reads as not checked, so the assistant can count and find submissions but not read or draft from them.
- PDFs aren't previewed: the route serves every file as a download with a sandbox CSP, and showing a PDF would mean rendering a customer's document on the portal's origin or adding a PDF viewer. Reported to the developer.
- The feedback service doesn't write triage yet (milo-os/feedback), so the security flag, similar posts and the draft never show on a real submission. Agreed with the developer to ship the page first.
- The smoke spec checks the page loads, not the table: whether the CI account may list submissions isn't known.

## Session Notes
- SDK, API functions, query hooks and the submissions helpers — Phase 1 complete.
- Routes, nav, queue table and review page with its four decisions — Phase 2 complete.
- Attachment download route — Phase 3 complete.
- Component and smoke specs; full checks pass — Phase 4 complete.
- Each decision was dry-run against staging with the request the page sends: accepted, apart from a repository that isn't offered and a rejection without a reason, which the API refuses.
- Posts list and post page, with hide and unhide dry-run against staging and the voters query checked there.
- Insights: top requests, organizations and an organization's page.
