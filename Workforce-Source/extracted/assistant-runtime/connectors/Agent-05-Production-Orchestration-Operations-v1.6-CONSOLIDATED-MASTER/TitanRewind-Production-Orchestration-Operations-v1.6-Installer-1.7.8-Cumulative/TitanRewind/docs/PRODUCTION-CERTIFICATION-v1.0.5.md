# Titan Rewind v1.0.5 Production-Profile Certification

Titan Rewind v1.0.5 activates the Blueprint v4.1 `titan-rewind` runtime profile only after extension-level gates demonstrate tenant isolation, RBAC/object authorization, deterministic replay boundaries, source completeness, historical artifact resolution, RSA evidence signatures, chain of custody, legal holds, resumable retention, bounded large-trace streaming, zero Blueprint architecture warnings, fault classification/circuit behaviour, concurrency invariants, DR contracts, accessibility/localization structure and supply-chain evidence.

The release distinguishes **package-profile certification** from **exact-host certification**. The extension package can validate against the production manifest schema while `verification.upgrade` and `verification.uninstall` remain false until the exact installed MagicAI host is exercised. This is intentional: schema compliance is not evidence that an unknown database/queue/theme deployment was tested.

See `HOST-CERTIFICATION.md` and `HOST-CERTIFICATION-STATUS.json` for the remaining external deployment gate.


## v1.0.5 navigation delta

Package-level production certification is inherited from v1.0.3. v1.0.5 adds a host-compatible menu self-heal path and a dedicated regression gate; no forensic/runtime authority boundary changed.


## v1.0.5 host authorization compatibility

Added the MagicAI/Titan host authority bridge described in `HOST-AUTHORIZATION-BRIDGE-v1.0.5.md`; package/runtime safety invariants remain unchanged.
