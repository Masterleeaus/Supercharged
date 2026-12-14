/**
 * Plugin connections: the WordPress plugins, apps and connectors the AI workforce can be assigned to.
 * scripts/new-plugin-connection.mjs adds new connections here.
 */
import type { PluginConnection } from '../types.ts';
import { connection as frontDesk } from './front-desk.ts';
import { connection as supercharged } from './supercharged.ts';
import { connection as sorted } from './sorted.ts';
import { connection as scheduled } from './scheduled.ts';
import { connection as workspaceCustomersPlugin } from './workspace-customers-plugin.ts';
import { connection as quotesPricingPlugin } from './quotes-pricing-plugin.ts';
import { connection as invoicesPaymentsPlugin } from './invoices-payments-plugin.ts';
import { connection as jobsOperationsPlugin } from './jobs-operations-plugin.ts';
import { connection as marketingPromotionsPlugin } from './marketing-promotions-plugin.ts';
import { connection as socialMediaPlugin } from './social-media-plugin.ts';
import { connection as teamsPayrollPlugin } from './teams-payroll-plugin.ts';
import { connection as financePlugin } from './finance-plugin.ts';
// new-plugin-connection: imports above this line

export const PLUGIN_CONNECTIONS: readonly PluginConnection[] = Object.freeze([
  frontDesk,
  supercharged,
  sorted,
  scheduled,
  workspaceCustomersPlugin,
  quotesPricingPlugin,
  invoicesPaymentsPlugin,
  jobsOperationsPlugin,
  marketingPromotionsPlugin,
  socialMediaPlugin,
  teamsPayrollPlugin,
  financePlugin,
  // new-plugin-connection: entries above this line
]);
