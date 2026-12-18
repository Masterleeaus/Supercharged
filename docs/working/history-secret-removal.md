# Titan Zero repository history security

Historical secret-removal planning is not an authorized operational procedure. If a credential is exposed, revoke/rotate it through the provider, determine scope, and coordinate approved remediation with the repository owner. Scan with redaction, avoid exposing secrets in reports, and verify remediation. Any history rewrite requires a separate reviewed plan, owner authorization, backup, collaborator coordination and protected-ref recovery; do not force-push or rewrite history as a documentation task.

See [secret rotation runbook](../generated/SECRET-ROTATION-RUNBOOK.md) and [release gate #473](https://github.com/Masterleeaus/Titan-Zero/issues/473). Prior planning evidence remains in Git history.
