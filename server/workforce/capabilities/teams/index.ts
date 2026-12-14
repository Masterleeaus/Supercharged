/**
 * The five functional Agent Teams. Fixed by the owner's direction in issue 489; add specialists through packs, not teams.
 */
import type { FunctionalTeam } from '../types.ts';
import { team as sales } from './sales.ts';
import { team as customerService } from './customer-service.ts';
import { team as growth } from './growth.ts';
import { team as operations } from './operations.ts';
import { team as financeAdmin } from './finance-admin.ts';

export const FUNCTIONAL_TEAMS: readonly FunctionalTeam[] = Object.freeze([
  sales,
  customerService,
  growth,
  operations,
  financeAdmin,
]);
