# Data model

The private `flatly` schema owns the source records. Supabase Auth provides user UUIDs. A profile stores typed housing fields and question responses in validated JSON. A host owns one room listing, with constrained status and photo paths. Interests link the pair and listing, with uniqueness in both directions. Acceptance grants access to chat on that interest ID. Messages, read receipts, blocks, reports and moderation actions have separate records. Role, listing status, pair lookup and message history have indexes.

`flatly.cities` holds each city, its ordered areas and whether it is open. Profiles and listings name a city beside their localities, and a match needs both to agree, so two cities can share an area name. A record without a city, from before `20261229120000_cities` or from app versions up to `0.1.5`, means Pune. See [Operations](OPERATIONS.md#open-a-city).

RLS is enabled for private tables. The client has no direct table grants. Narrow, authenticated RPCs run as definer with a pinned search path and actor checks. Candidates expose only a limited projection. Storage uses a private bucket, an owned path prefix and authenticated downloads gated by ownership or housing eligibility. Blocking denies new reads and messages in either direction. Previously issued signed URLs may remain usable until expiry or revocation. See [legacy media cutover](STAGING.md).

`flatly.visits` holds one row per person per day in India on which they opened the app, with no time, device or screen. `account_status` writes it, only for an active account that has accepted any published policies. `flatly.weekly_reports` holds saved totals and `flatly.test_accounts` lists the accounts they leave out. See [Operations](OPERATIONS.md#weekly-beta-report).

Deletion hides the account and cascades profile, listings, requests and messages immediately. Operator cleanup removes Storage files before deleting the Auth record. A UUID tombstone denies outstanding tokens, and reports can remain with references cleared. See the operations guide for retention and access decisions.
