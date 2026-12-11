import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const json = (body: Record<string, unknown>, status = 200) => Response.json(body, {
  status,
  headers: { 'Cache-Control': 'no-store' },
});

function isAnonymousUser(user: { is_anonymous?: boolean }) {
  return user.is_anonymous === true;
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method Not Allowed' }, 405);

  const authorization = request.headers.get('Authorization');
  const bearerMatch = authorization?.match(/^Bearer\s+(.+)$/i);
  const token = bearerMatch?.[1].trim() ?? '';
  if (!token) return json({ error: 'Unauthorized' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: 'Account deletion is not configured' }, 503);

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: { user }, error: userError } = await userClient.auth.getUser(token);
  if (userError || !user) return json({ error: 'Unauthorized' }, 401);
  if (!isAnonymousUser(user)) return json({ error: 'Only anonymous accounts can be deleted here' }, 403);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const deletion = await adminClient.auth.admin.deleteUser(user.id, false);
  if (deletion.error && deletion.error.status !== 404) return json({ error: 'Account deletion failed' }, 502);

  const verification = await adminClient.auth.admin.getUserById(user.id);
  const userIsAbsent = verification.error?.status === 404 && !verification.data.user;
  if (!userIsAbsent || verification.error?.status !== 404 || verification.data.user) {
    return json({ error: 'Account deletion could not be verified' }, 502);
  }

  return json({ deleted: true, alreadyDeleted: deletion.error?.status === 404 });
});
