import type { TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import type { ModelBudgetPort } from './model-provider.ts';

export interface ModelBudgetPolicy {
  model: string;
  inputMicrosPerMillion: number;
  outputMicrosPerMillion: number;
  maxRunTokens: number;
  maxRunMicros: number;
  maxCompanyDayTokens: number;
  maxCompanyDayMicros: number;
}

export function createModelBudgetPort(
  companyId: string,
  transact: <T>(work: (client: TenantQueryClient) => Promise<T>) => Promise<T>,
  policy: ModelBudgetPolicy,
): ModelBudgetPort;
