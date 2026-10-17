-- ADR-0014: the `auth` module voids the head of a refresh-token chain when it forgives a retry of
-- the parent. sfa_platform may set `voided_at`, nothing else new (`parent_id` is written on INSERT,
-- which the role already has). Sensitive: change only in a PR labelled `sensitive`.
GRANT UPDATE ("voided_at") ON "refresh_token" TO sfa_platform;
