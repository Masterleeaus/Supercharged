import type { FunctionalTeam } from '../types.ts';

/**
 * Customer Service team (issue 489). Its specialists are the pack roles placed on "customer-service" in server/workforce/capabilities/packs.
 */
export const team: FunctionalTeam = {
  id: 'customer-service',
  version: '1.0.0',
  name: 'Customer Service',
  description:
    "Looks after customers: reception, the inbox, questions, complaints, callbacks and keeping customers coming back.",
  coordinator: 'customer-service-team-lead',
};
