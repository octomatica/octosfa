-- Name of a user from the user screens (task 4.2, ADR-0051 п. 9): the `auth` module (sfa_platform)
-- may change `user.name`. Grant only, no data is changed; email and the Platform admin flag still
-- cannot be changed. Sensitive: change only in a PR labelled `sensitive`.
GRANT UPDATE ("name") ON "user" TO sfa_platform;
