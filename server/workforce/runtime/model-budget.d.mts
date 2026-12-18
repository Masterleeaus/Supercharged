import type { TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import type { ModelBudgetPort } from './model-provider.ts';

interface ModelBudgetBase {
  model: string;
  inputMicrosPerMillion: number;
  outputMicrosPerMillion: number;
  maxRunTokens: number;
  /** Workload attribution, never a separate commercial allowance. */
  pool: 'assistant' | 'team' | 'smart_task';
}

export type ModelBudgetPolicy = ModelBudgetBase & ({
  commercial?: undefined;
  maxRunMicros: number;
  /** The legacy UTC window the period caps cover. */
  period: 'day' | 'month';
  maxPeriodTokens: number;
  maxPeriodMicros: number;
} | {
  commercial: Readonly<{ funding: 'managed' | 'byok'; tier: 'assistant' | 'agent_team'; priceCurrency: string; priceRevision: string; companyMonthlyTokens?: number; companyMonthlyAudMicros?: number; managedMonthlyAudMicros?: number }>;
});

export function createModelBudgetPort(
  companyId: string,
  transact: <T>(work: (client: TenantQueryClient) => Promise<T>) => Promise<T>,
  policy: ModelBudgetPolicy,
): ModelBudgetPort;
