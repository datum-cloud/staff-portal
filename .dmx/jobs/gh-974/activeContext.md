# Active Context: gh-974

## Open Learnings
- `Form.Autosearch` only shows results after typing, and picks a lone result by itself. The merge dialog uses `Form.Autocomplete` with `onSearchChange`, which opens with suggestions and doesn't filter them again on the client.
- `DialogForm` marks a field required whenever its zod type isn't optional, so the approve form's repository is `optional()`.
- `respondWithApiError` sends a plain `Error`'s message to the browser. A route that calls an upstream by `fetch` passes `responseError: new HttpError(SERVER_ERROR_MESSAGE, 500, requestId)`, as the internal proxy does.

## Open Decisions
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
