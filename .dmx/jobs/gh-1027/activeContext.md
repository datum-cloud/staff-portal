# Active Context: gh-1027

## Open Learnings
- `pnpm graphql` against staging can fail with `terminated` while downloading the 18 MB schema: it did four times on 2026-12-23, then worked the same day. Retry before changing the script.

## Open Decisions
- None.

## Session Notes
- Offers are read through the gateway, like `expiresAt`, rather than by listing invitations again over REST.
