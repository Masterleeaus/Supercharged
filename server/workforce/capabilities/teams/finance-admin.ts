import type { FunctionalTeam } from '../types.ts';

/**
 * Finance Administration team (issue 489). Its specialists are the pack roles placed on "finance-admin" in server/workforce/capabilities/packs.
 */
export const team: FunctionalTeam = {
  id: 'finance-admin',
  version: '1.0.0',
  name: 'Finance Administration',
  description:
    "Keeps the paperwork straight: quote and invoice admin, payment status, expenses, reconciliation and reports, with no money moved by an agent.",
  coordinator: 'finance-admin-team-lead',
};
