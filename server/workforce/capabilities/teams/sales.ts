import type { FunctionalTeam } from '../types.ts';

/**
 * Sales team (issue 489). Its specialists are the pack roles placed on "sales" in server/workforce/capabilities/packs.
 */
export const team: FunctionalTeam = {
  id: 'sales',
  version: '1.0.0',
  name: 'Sales',
  description:
    "Finds and wins work: leads, enquiries, qualifying customers, preparing quotes and turning them into booked jobs.",
  coordinator: 'sales-team-lead',
};
