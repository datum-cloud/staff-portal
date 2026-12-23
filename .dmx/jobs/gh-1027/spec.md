---
ticket: gh-1027
branch: 1027-show-an-organizations-email-domain-joining-status
summary: Show staff whether people can join an organization by email domain
ticketing: github-issues
---

# Show an organization's email domain joining status

**Ticket:** [#1027](https://github.com/datum-cloud/staff-portal/issues/1027)
**Type:** feature
**Branch:** 1027-show-an-organizations-email-domain-joining-status

---

## Context
Owners can let anyone at their email domain join without an invitation. Staff can't see the setting, and the offers Milo makes look like ordinary invitations on the Members tab.

## Scope
- An "Email domain joining" row in the overview's Account card: Off, On, Paused or Checking. Once set up it opens a read-only dialog with the domains, the role and, when paused, Milo's reason.
- Members tab: offers are labelled with their domain and can't be resent. The resend API function refuses them too.
- graphql-gateway: `OrgMember.emailDomain` ([milo-os/graphql-gateway#189](https://github.com/milo-os/graphql-gateway/pull/189)).

## Out of Scope
- Letting staff change the setting.
- Cancel on offers, which stays as it is.

## Technical Approach
- The status comes from `spec.emailDomainJoining` and the `EmailDomainsVerified` condition on the organization the page already loads. No setting is Off; a missing or Unknown condition is Checking.
- The gateway must have `emailDomain` in an environment before the portal ships there, or the members query fails.
