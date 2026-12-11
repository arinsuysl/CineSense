import {
  createTmdbClient,
  TmdbApiError,
  type TmdbConfiguration,
} from '../_shared/tmdb.ts';
import { isProviderAllowed } from '../_shared/providerAccess.ts';

type RuntimeConfig = {
  tmdbEnabled: boolean;
  testAdminSecret: string;
  tmdbToken: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
};

type Dependencies = {
  config: RuntimeConfig;
  tmdbClient: { getConfiguration: () => Promise<TmdbConfiguration> };
  authenticate: (authorization: string) => Promise<boolean>;
  providerAllowed: (token: string) => Promise<boolean>;
};

type DenoRuntime = {
  env: { get(name: string): string | undefined };
  serve: (handler: (request: Request) => Response | Promise<Response>) => void;
};

const denoRuntime = (globalThis as typeof globalThis & { Deno?: DenoRuntime }).Deno;

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function readBearerToken(authorization: string | null) {
  if (!authorization?.startsWith('Bearer ')) return null;
  const token = authorization.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function safeReasonCode(error: unknown) {
  if (error instanceof TmdbApiError) return error.code;
  return 'tmdb_unavailable';
}

export async function handleTmdbConnectionTest(
  request: Request,
  dependencies: Dependencies,
) {
  if (request.method !== 'POST') {
    return json({ success: false, reason_code: 'method_not_allowed' }, 405);
  }

  const bearerToken = readBearerToken(request.headers.get('Authorization'));
  if (!bearerToken) {
    return json({ success: false, reason_code: 'authorization_required' }, 401);
  }

  if (!dependencies.config.testAdminSecret) {
    return json({ success: false, reason_code: 'test_secret_not_configured' }, 503);
  }

  const suppliedSecret = request.headers.get('x-tmdb-test-secret');
  if (!suppliedSecret || suppliedSecret !== dependencies.config.testAdminSecret) {
    return json({ success: false, reason_code: 'unauthorized' }, 401);
  }

  if (!await dependencies.authenticate(`Bearer ${bearerToken}`)) {
    return json({ success: false, reason_code: 'unauthorized' }, 401);
  }

  if (!dependencies.config.tmdbEnabled) {
    return json({ success: false, reason_code: 'tmdb_disabled' }, 503);
  }
  if (!await dependencies.providerAllowed(bearerToken)) {
    return json({ success: false, reason_code: 'provider_not_allowlisted' }, 403);
  }

  try {
    const configuration = await dependencies.tmdbClient.getConfiguration();
    return json({
      success: true,
      provider: 'tmdb',
      configuration_valid: true,
      secure_base_url: configuration.images.secure_base_url,
      poster_sizes: configuration.images.poster_sizes,
      backdrop_sizes: configuration.images.backdrop_sizes,
    });
  } catch (error) {
    return json({ success: false, reason_code: safeReasonCode(error) }, 502);
  }
}

function getRuntimeConfig(): RuntimeConfig {
  return {
    tmdbEnabled: denoRuntime?.env.get('TMDB_ENABLED')?.toLowerCase() === 'true',
    testAdminSecret: denoRuntime?.env.get('TMDB_TEST_ADMIN_SECRET') ?? '',
    tmdbToken: denoRuntime?.env.get('TMDB_READ_ACCESS_TOKEN') ?? '',
    supabaseUrl: denoRuntime?.env.get('SUPABASE_URL') ?? '',
    supabaseAnonKey: denoRuntime?.env.get('SUPABASE_ANON_KEY') ?? '',
    supabaseServiceRoleKey: denoRuntime?.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  };
}

async function createDependencies(): Promise<Dependencies> {
  const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2.49.8');
  const config = getRuntimeConfig();
  const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const admin = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return {
    config,
    tmdbClient: createTmdbClient({
      token: config.tmdbToken,
      enabled: config.tmdbEnabled,
    }),
    authenticate: async (authorization) => {
      const token = readBearerToken(authorization);
      if (!token || !config.supabaseUrl || !config.supabaseAnonKey) return false;
      const { data: { user }, error } = await supabase.auth.getUser(token);
      return !error && Boolean(user);
    },
    providerAllowed: async (token) => {
      const { data, error } = await supabase.auth.getUser(token);
      return !error && Boolean(data.user) && await isProviderAllowed(admin, data.user.id, 'tmdb');
    },
  };
}

if (denoRuntime?.serve) {
  denoRuntime.serve(async (request: Request) => handleTmdbConnectionTest(request, await createDependencies()));
}
