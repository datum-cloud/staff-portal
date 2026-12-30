---
ticket: gh-1026
branch: 1026-allow-staff-users-to-update-organization-company-name-speccontactinfobusinessname
summary: Let staff set, change or clear an organization's company name
ticketing: github-issues
---

# Let staff update an organization's company name

**Ticket:** [#1026](https://github.com/datum-cloud/staff-portal/issues/1026)
**Type:** feature
**Branch:** 1026-allow-staff-users-to-update-organization-company-name-speccontactinfobusinessname

---

## Context
`Organization.spec.contactInfo.businessName` is optional at onboarding. When a customer skips it, staff can't fill it in from the portal.

## Scope
- A "Company name" row in the organization overview's Account card (`OrgAccountCard`), opening a dialog that sets, changes or clears the name.
- API function and mutation hook: a merge patch of that one field, `null` to clear.
- Unit and component tests.
- milo repo: a `resourcemanager-organization-editor` role (get, update and patch on organizations).
- infra repo: a staging `PolicyBinding` that gives `staff-users` the role.

## Out of Scope
- The other contact fields (name, email, address).
- `OrgDetailsCard` and `OrgContactCard`, which the ticket names: no page renders them.
- The production `PolicyBinding`, which follows once staging works and production runs a milo release with the role.

## Technical Approach
- Milo requires `contactInfo.name` and `contactInfo.email`, so the row can't be edited until the organization has both.
- Milo decides who may save. A refusal shows the API client's error toast and leaves the dialog open.
