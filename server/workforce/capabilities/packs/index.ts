/**
 * Every capability pack Supercharged ships. scripts/new-capability-pack.mjs adds new packs here.
 */
import type { CapabilityPack } from '../types.ts';
import { pack as schedulingEnquiries } from './scheduling-enquiries.ts';
import { pack as workspaceCustomers } from './workspace-customers.ts';
import { pack as quotesPricing } from './quotes-pricing.ts';
import { pack as invoicesPayments } from './invoices-payments.ts';
import { pack as jobsOperations } from './jobs-operations.ts';
import { pack as marketingPromotions } from './marketing-promotions.ts';
import { pack as teamsPayroll } from './teams-payroll.ts';
import { pack as financeManager } from './finance-manager.ts';
// new-capability-pack: imports above this line

export const CAPABILITY_PACKS: readonly CapabilityPack[] = Object.freeze([
  schedulingEnquiries,
  workspaceCustomers,
  quotesPricing,
  invoicesPayments,
  jobsOperations,
  marketingPromotions,
  teamsPayroll,
  financeManager,
  // new-capability-pack: entries above this line
]);
