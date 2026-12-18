# Coordinated Pass 5 — Workforce Member ↔ Runtime Profile Binding

The Agents core now consumes a mandatory Workforce-selected runtime profile. It does not choose `default`, and profile/provider/model overrides outside the profile payload are rejected by construction. The Agent Runtime remains proposal-only.
