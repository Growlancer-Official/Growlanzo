// Admin owner bootstrap
// One-time account creation for the platform owner. The browser only ever holds
// a short-lived setup token from the URL; the account itself is created
// server-side by the admin-bootstrap edge function with email + password and no
// verification code. Sub-admins are created from the console (verify lib/adminTeam).

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export interface CreateOwnerInput {
  token: string;
  name: string;
  email: string;
  password: string;
}

export interface CreateOwnerResult {
  success: boolean;
  error?: string;
}

export async function createOwnerAccount(input: CreateOwnerInput): Promise<CreateOwnerResult> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    return { success: false, error: 'Admin setup is not configured on this deployment.' };
  }

  try {
    const response = await fetch(`${SUPABASE_URL}/functions/v1/admin-bootstrap`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(input),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.success !== true) {
      return { success: false, error: data?.error || 'Could not create the owner account.' };
    }
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Network error. Please try again.',
    };
  }
}
