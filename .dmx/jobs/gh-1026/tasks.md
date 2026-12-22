# Tasks: gh-1026

## Phase 1: Portal
- [x] `orgBusinessNameUpdateMutation` and `useUpdateOrgBusinessNameMutation`
- [x] `EditCompanyNameDialog`, opened from the Account card's Company name row
- [x] Unit and component tests; message catalog

## Phase 2: Permissions
- [x] milo: add the `resourcemanager-organization-editor` role
- [x] infra: bind the role to `staff-users` on `Organization` in staging
- [ ] Release milo, and move production past v0.44.0 to pick up the role
- [ ] infra: promote the binding to production
- [ ] Save a company name as staff once the binding is live
