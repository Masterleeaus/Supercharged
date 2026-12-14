import type { FunctionalTeam } from '../types.ts';

/**
 * Operations team (issue 489). Its specialists are the pack roles placed on "operations" in server/workforce/capabilities/packs.
 */
export const team: FunctionalTeam = {
  id: 'operations',
  version: '1.0.0',
  name: 'Operations',
  description:
    "Gets the work done: bookings, scheduling, dispatch, jobs, field crews and service delivery, through the booking and job systems.",
  coordinator: 'operations-team-lead',
};
