// Admin owner bootstrap
// Server-side creation of the platform owner with email + password and no
// verification code. Two server-gated paths:
//   • a one-time setup token from a link (/admin?setup=…), or
//   • first-run signup, allowed only while no owner exists yet.
// Sub-admins are created from the console or the /admin signup page (adminTeam).
//
// The browser never sees the service-role key: both paths go through the
// admin-bootstrap edge function.

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export interface CreateOwnerInput {
  token?: string;
  name: string;
  email: string;
  password: string;
}

export interface CreateOwnerResult {
  success: boolean;
  error?: string;
}

export interface AdminSetupStatus {
  /** True once a platform owner exists — the signup form then closes. */
  ownerExists: boolean;
}

const NOT_CONFIGURED = 'Admin setup is not configured on this deployment.';

async function callBootstrap(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { success: false, error: NOT_CONFIGURED };
  }

  const response = await fetch(`${SUPABASE_URL}/functions/v1/admin-bootstrap`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => ({}));
  return { ...data, httpOk: response.ok };
}

/** Server-side truth for whether the owner signup form should be offered. */
export async function fetchAdminSetupStatus(): Promise<AdminSetupStatus> {
  try {
    const data = await callBootstrap({ action: 'status' });
    return { ownerExists: data.owner_exists === true };
  } catch {
    // The server re-checks on submit, so a failed probe only affects copy.
    return { ownerExists: false };
  }
}

export async function createOwnerAccount(input: CreateOwnerInput): Promise<CreateOwnerResult> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { success: false, error: NOT_CONFIGURED };
  }

  try {
    const data = await callBootstrap({
      token: input.token || '',
      name: input.name,
      email: input.email,
      password: input.password,
    });
    if (data.httpOk !== true || data.success !== true) {
      return {
        success: false,
        error: typeof data.error === 'string' ? data.error : 'Could not create the owner account.',
      };
    }
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Network error. Please try again.',
    };
  }
}
