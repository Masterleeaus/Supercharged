import type { TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import type { ModelBudgetPort } from './model-provider.ts';

export interface ModelBudgetPolicy {
  model: string;
  inputMicrosPerMillion: number;
  outputMicrosPerMillion: number;
  maxRunTokens: number;
  maxRunMicros: number;
  /** The allowance this call spends. */
  pool: 'assistant' | 'team' | 'smart_task';
  /** The UTC window the period caps cover. */
  period: 'day' | 'month';
  maxPeriodTokens: number;
  maxPeriodMicros: number;
}

export function createModelBudgetPort(
  companyId: string,
  transact: <T>(work: (client: TenantQueryClient) => Promise<T>) => Promise<T>,
  policy: ModelBudgetPolicy,
): ModelBudgetPort;
