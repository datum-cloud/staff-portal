---
ticket: gh-974
branch: feature-gh-974-feedback-review-queue
summary: Feedback review queue and submission review page under Customers
ticketing: github-issues
---

# Feedback review queue and submission review page

**Ticket:** [#974](https://github.com/datum-cloud/staff-portal/issues/974)
**Type:** feature
**Branch:** feature-gh-974-feedback-review-queue

---

## Context
Customers can send feedback privately through datumctl, and soon the cloud portal and Patch (datum-cloud/enhancements#951). Each one is a `Submission` in `feedback.miloapis.com/v1alpha1` that waits for a staff decision on its `SubmissionReview`. Staff have nowhere to make that decision today except the API. This is the first part of #974: the queue and the review page. Posts, insights and the assistant's tools follow in their own PRs.

## Scope
- `app/resources/openapi/feedback.miloapis.com/v1alpha1`: the generated SDK.
- `app/resources/request/client/apis/feedback.api.ts` and `queries/feedback.queries.ts`: submissions, reviews, one post, feedback sources, a post search, and the decision.
- `app/features/feedback`: the queue table, the review page with its four decisions, and the pure helpers behind them (`lib/submissions.ts`).
- Routes `/customers/feedback` and `/customers/feedback/:submissionName`, a Feedback entry in the Customers nav and breadcrumb switcher.
- `app/server/routes/feedback.ts`: `GET /api/feedback/submissions/:name/attachments/:ref`, which fetches an attachment from feedback-uploads with the staff member's token.
- Tests: vitest for the helpers and the server route, a Cypress component spec for the review page and the queue, a read-only smoke spec.

## Out of Scope
- Posts (hide and unhide, voters), insights and the assistant's feedback tools: later PRs on #974.
- The security reports queue. Staff who aren't on the Security Team can't read reports.
- Triage in the feedback service (similar posts, a draft, a fraud score). The page shows triage when a review has it, but the service doesn't write it yet.
- Editing a decision. The API refuses it once set.

## Technical Approach
- Request layering as elsewhere: page → query hook → API function → generated SDK → `/api/internal`. The feedback API is platform-scoped, so no control-plane base URL, like fraud.
- The queue walks every page of submissions and reviews (`walkCursorPages`), joins them by name, and sorts what needs a decision first, longest waiting at the top (`sortReviewQueue`).
- A decision is one merge patch of `SubmissionReview.spec`. The review page polls while a decision is being carried out (`status.applied` false), and shows the service's `Applied` condition message.
- Approve starts from the triage draft, or the submitter's own title and body when there is none, and offers the repositories in `FeedbackSource.status.writeBackRepositories`. Leaving the default sends no repository.
- Merge suggests posts like the submission's title (a `ResourceSearchQuery` for `Post`), then searches as staff type. Shipped and closed posts aren't offered.
- Attachments show on the page by type (`getAttachmentPreview`): the four image types uploads accepts go in an `<img>`, text and JSON are read as text (the first 64 KB) into a `<pre>`, and anything else, PDFs included, is a download. A customer's file is never rendered as a document.
- The attachment route validates both path parts, forces `Content-Disposition: attachment` with a sandbox CSP, and never sends upstream error text to the browser. feedback-uploads is found beside the API (`api.<env>` → `feedback-uploads.<env>`), or from `FEEDBACK_UPLOADS_URL`.

---

## Questions
1. Where does Feedback go in the navigation?
   Answer: Under Customers (developer's choice).

2. One PR for all of #974, or one per part?
   Answer: One per part, starting with the queue and review page, since staff can't review anything today.
