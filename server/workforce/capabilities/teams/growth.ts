import type { FunctionalTeam } from '../types.ts';

/**
 * Growth team (issue 489). Its specialists are the pack roles placed on "growth" in server/workforce/capabilities/packs.
 */
export const team: FunctionalTeam = {
  id: 'growth',
  version: '1.0.0',
  name: 'Growth',
  description:
    "Grows the business: campaigns, promotions, social posts, reviews, reputation and winning back past customers, with every send approved.",
  coordinator: 'growth-team-lead',
};
