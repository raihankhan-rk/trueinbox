import { guerrillamailAdapter } from './guerrillamail.js'
import type { ProviderAdapter } from './types.js'

/**
 * Register provider adapters here. Prefer small, one-file modules with a
 * clear URL + parser. Blocked providers should return [] rather than throw.
 */
export const adapters: ProviderAdapter[] = [guerrillamailAdapter]

export type { ProviderAdapter }
