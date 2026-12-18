# Titan Zero release and deployment boundary

**Only customer-facing business application:** Titan Zero.  
**Public website:** https://titanzero.io  
**Application / login / workspace:** https://titanzero.pro

## Deployment target

Titan Zero is deployed as one application at `titanzero.pro`. The public marketing website remains a separate static deliverable in `Masterleeaus/Titan-zero-website` at `titanzero.io`. Front Desk remains the optional WordPress plugin and distribution channel, with standalone Free local booking.

Business, scheduling, workforce, communications and AI capabilities belong to the application. Native identity and tenant authority are part of the same application.

## Prohibited target assumptions

- Deploy only the canonical application origin and use native authentication; do not introduce separate app shells or login authorities.
- Do not deploy the Titan Zero app source to the `titanzero.io` marketing webroot.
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
