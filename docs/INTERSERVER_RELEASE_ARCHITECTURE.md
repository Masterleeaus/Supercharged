# Supercharged release and deployment boundary

**Decision date:** 14 December 2026  
**Only customer-facing business application:** Supercharged.  
**Public website:** https://titanzero.io  
**Application / login / workspace:** https://titanzero.pro

## Deployment target

Supercharged is deployed as one application at `titanzero.pro`. The public marketing website remains a separate static deliverable in `Masterleeaus/Titan-zero-website` at `titanzero.io`. Front Desk remains the optional WordPress plugin and distribution channel, with standalone Free local booking.

Sorted, Scheduled and Skilled are donor repositories only. Their required capabilities are modules inside Supercharged; they are not independent app deployments, login domains or permanent data authorities. Synced, Solo, Agent Teams and Smart Tasks are capabilities/configurations within Supercharged, not separate applications. Central and Logto are retired from the target architecture.

## Prohibited target assumptions

- Do not deploy `app.superchargedat.work`, `app.syncedat.work`, `app.scheduledat.work`, `app.sortedat.work` or `app.skilledat.work`.
- Do not keep separate customer-facing `*.at.work` app shells or logins.
- Do not route Supercharged authentication through Central or Logto.
- Do not deploy the Supercharged app source to the `titanzero.io` marketing webroot.
- Do not interpret a repository configuration, old DNS record or historical document as proof of a live production domain.

## Release policy

1. PRs pass the repository CI, security and tenant-isolation gates.
2. Build and identify an immutable commit/artifact.
3. Verify the actual InterServer domain assignment, DNS, TLS, SSH identity, runtime, database, health route and backup/restore procedure.
4. Stage the candidate on the `titanzero.pro` application host.
5. Run native auth, MVP workflow, Front Desk integration, tenant-isolation and rollback checks.
6. Promote the same tested artifact with production approval.
7. Record deployed SHA, host verification, smoke tests and rollback evidence.

## Hosting facts still to verify

The target hostname is decided; the actual DNS, TLS certificate, DirectAdmin document root, SSH host key/port/user, process manager, reverse-proxy mapping, database connection, environment secrets and health endpoint still require direct host verification. No production readiness claim is made by this document.
