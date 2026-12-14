import type { PluginConnection } from '../types.ts';

/** Scheduled: see docs/CAPABILITY_PACKS.md. */
export const connection: PluginConnection = {
  id: "scheduled",
  version: '1.0.0',
  name: "Scheduled",
  description:
    "Scheduled's bookings, calendars and availability. Agents draft and raise tasks; only Scheduled commits a booking.",
  target: { kind: "app", appId: "scheduled" },
  capabilities: ["scheduling-enquiries"],
  releaseState: 'planned',
  notes: [
    "Scheduled remains the booking authority (issue 614).",
  ],
};
