# ARCHIVED — Central/Logto login and legacy Front Desk pairing guide

> **Do not execute any instruction in this file.** This guide describes a retired authentication and deployment design. It is retained solely for historical investigation and migration inventory. It is not a supported setup procedure, and its hostnames, callback URLs, endpoints, environment variables, scripts, credentials workflow and code paths must not be treated as current or re-enabled.
>
> **Current architecture:** Supercharged is the only Titan Zero business application. Public website: https://titanzero.io. Login/workspace entry: https://titanzero.pro. Supercharged owns native authentication, sessions, companies, memberships, roles, permissions, entitlements and migration registry. Central and Logto are retired from the target architecture. External provider OAuth belongs to Supercharged's per-company connector credential vault.
>
> Required replacement work is tracked in [#471 native authentication](https://github.com/Masterleeaus/Supercharged/issues/471), [#476 connector platform](https://github.com/Masterleeaus/Supercharged/issues/476), [#477 Front Desk integration](https://github.com/Masterleeaus/Supercharged/issues/477), and [#632 Central capability extraction and dependency retirement](https://github.com/Masterleeaus/Supercharged/issues/632).
>
> Any code referenced by this historical guide must be independently inventoried and removed/replaced only through the migration issues. Do not infer that a legacy route, variable, host or deployment is still active merely because it appears below in Git history.
