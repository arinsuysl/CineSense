export type ExternalProvider = 'gemini' | 'tmdb';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Provider access is intentionally fail-closed. The caller must use the
 * service-role client; the database function itself is not executable by
 * anonymous or authenticated clients.
 */
export async function isProviderAllowed(admin: { rpc: (name: string, args: Record<string, unknown>) => Promise<{ data?: unknown; error?: unknown }> }, userId: string, provider: ExternalProvider): Promise<boolean> {
  if (!UUID_PATTERN.test(userId)) return false;
  try {
    const { data, error } = await admin.rpc('check_provider_access', { p_user_id: userId, p_provider: provider });
    if (error) return false;
    if (typeof data === 'boolean') return data;
    if (Array.isArray(data)) return data[0] === true || data[0]?.allowed === true;
    return typeof data === 'object' && data !== null && (data as { allowed?: unknown }).allowed === true;
  } catch {
    return false;
  }
}
