# Active Context: gh-1026

## Open Learnings
- Staff organization access comes from the `staff-org-manager` role, applied by hand with kubectl and not in the milo or infra repos. On 2026-12-22 a production access review denied patch, update and delete on organizations to a staff user.

## Open Decisions
- Bind a new narrow role instead of `resourcemanager-editor` or the organization admin role, which also allow creating organizations and deleting projects or organizations.

## Session Notes
- Portal change, milo role and staging binding written. Production still needs a milo release and its own binding.
- Developer's decision: don't hide the edit option from staff without the permission, matching the portal's other actions.
