// Admin first-run signup flow
// After the owner creates their account from /admin, the console guard would
// normally swap the page for the dashboard. This short-lived session flag keeps
// the account-setup page visible so the owner can add the first sub-admins in
// the same session; "Open admin console" clears it.

const FLOW_KEY = 'growlanzo_admin_signup_flow';

export function startAdminSignupFlow(): void {
  try {
    sessionStorage.setItem(FLOW_KEY, '1');
  } catch {
    // sessionStorage unavailable — the guard simply opens the console.
  }
}

export function isAdminSignupFlowActive(): boolean {
  try {
    return sessionStorage.getItem(FLOW_KEY) === '1';
  } catch {
    return false;
  }
}

export function endAdminSignupFlow(): void {
  try {
    sessionStorage.removeItem(FLOW_KEY);
  } catch {
    // noop
  }
}
