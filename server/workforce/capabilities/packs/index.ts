/**
 * The nine capability packs (issue 489). scripts/new-plugin-connection.mjs adds new packs here.
 */
import type { CapabilityPack } from '../types.ts';
import { pack as workspaceCustomers } from './workspace-customers.ts';
import { pack as schedulingEnquiries } from './scheduling-enquiries.ts';
import { pack as quotesPricing } from './quotes-pricing.ts';
import { pack as invoicesPayments } from './invoices-payments.ts';
import { pack as jobsOperations } from './jobs-operations.ts';
import { pack as marketingPromotions } from './marketing-promotions.ts';
import { pack as socialMedia } from './social-media.ts';
import { pack as teamsPayroll } from './teams-payroll.ts';
import { pack as finance } from './finance.ts';
// new-capability-pack: imports above this line

export const CAPABILITY_PACKS: readonly CapabilityPack[] = Object.freeze([
  workspaceCustomers,
  schedulingEnquiries,
  quotesPricing,
  invoicesPayments,
  jobsOperations,
  marketingPromotions,
  socialMedia,
  teamsPayroll,
  finance,
  // new-capability-pack: entries above this line
]);
