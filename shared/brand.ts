/** Default product name for the primary Titan Zero app chrome. */
export const PLATFORM_UI_NAME = 'Titan Zero' as const;

/**
 * Normalize only the app-level platform name. Explicit custom names such as a customer's business
 * identity remain untouched; the exact former platform defaults fall forward to Titan Zero.
 */
export function normalizePlatformAppName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || /^(?:agentlabs|supercharged)$/i.test(value.trim())) {
    return PLATFORM_UI_NAME;
  }
  return value;
}

/**
 * Existing default used by notification/email integrations and provider labels outside the primary
 * app chrome. Keep it separate so the login/workspace rebrand does not silently change those flows.
 * Compatibility identifiers (storage keys, window globals, DOM id prefixes) are not derived from it.
 */
export const PRODUCT_NAME = 'Supercharged' as const;
