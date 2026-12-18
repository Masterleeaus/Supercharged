# Workforce source

This folder holds the sorted source material for the app's AI: the Assistant (#474) and the Agent Teams (#489).

- `BLUEPRINT.md`: how this material is used to finish the Assistant and the three MVP teams, and what to build first.
- `INVENTORY.md`: every package that was in the uploaded zips, its verdict and where it went. `inventory.json` is the same list for scripts.
- `definitions/`: JSON definitions (agent architecture, workforce rules, team and role catalogue) the app can read or turn into TypeScript.
- `port/`: the newest copy of each PHP engine the Assistant and teams need, kept as reference source to port into native TypeScript. Never run, install or import it.

The original zips are no longer in the tree, because archives fail the no-committed-artifacts check. Older versions, post-MVP engines and dropped material can be restored from commit `871943fc6f113ff698ec4822fe6d6ae03137f8d2` (see `INVENTORY.md`).

Do not add archives here. Unpack new donor uploads outside the repo, sort them, and add only what is needed, with an inventory entry.
