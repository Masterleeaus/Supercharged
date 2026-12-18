# Coordinated Pass 5 — Workforce Runtime Profile Consumption

Titan Agent Runtime no longer chooses a default intelligence profile for Workforce requests. `runtime_profile_id` is required and the profile payload ID must exactly match the Workforce-selected identity value.

The runtime consumes persona, model/provider policy, memory policy, channel behaviour and reasoning configuration. It records the profile fingerprint in runtime result metadata. Profile data does not grant business execution authority; the runtime remains proposal-only.
