import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IDENTITY_VERIFICATION_ENABLED, KYC_REQUIRED_FOR_ACTIONS } from '../lib/featureFlags';
import { requireKycForAction } from '../lib/kycGate';

/**
 * Verification — Coming Soon for BOTH roles (launch decision, Nov 2026).
 *
 * What this locks:
 *   1. the client flag is OFF and the shared screen is a Coming Soon page with
 *      no form, upload or OTP submission;
 *   2. no dashboard header nags a user to "verify now";
 *   3. the server submission RPCs are revoked from app roles, so a direct API
 *      call cannot start or complete verification;
 *   4. the round green check is the ACCOUNT-verified badge (name + email +
 *      phone) and reads `verification_status`; the green PRO pill stays
 *      subscription-only. Neither is a KYC claim.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const FREELANCER_SHELL = read('src/layouts/DashboardLayout.tsx');
const CLIENT_SHELL = read('src/layouts/ClientDashboardLayout.tsx');
const PAGE = read('src/pages/dashboard/IdentityVerificationPage.tsx');
const MIGRATION = read('supabase/migrations/20271128000000_launch_referral_caps_custom_project_and_verification.sql');
const PRO_BADGE = read('src/components/ProBadge.tsx');
const PRIVACY = read('src/pages/PrivacyPage.tsx');

describe('verification is Coming Soon for both roles', () => {
  it('the feature flag is off', () => {
    expect(IDENTITY_VERIFICATION_ENABLED).toBe(false);
  });

  it('the shared screen renders Coming Soon and no submission control', () => {
    expect(PAGE).toContain('Coming Soon');
    expect(PAGE).not.toContain("'refresh_light_kyc'");
    expect(PAGE).not.toContain("'request_phone_otp'");
    expect(PAGE).not.toContain("'verify_phone_otp'");
    expect(PAGE).not.toMatch(/type=["']file["']/i);
    expect(PAGE).not.toMatch(/<input/i);
    expect(PAGE).not.toMatch(/<form/i);
    expect(PAGE).not.toMatch(/document_(type|url|file|number)/i);
    // The Coming Soon copy names documents only to say they are NOT collected.
    expect(PAGE).toMatch(/No Aadhaar, PAN, passport/i);
  });

  it('no dashboard prompts a user to verify now', () => {
    expect(FREELANCER_SHELL).not.toContain('VerifyNowHeaderButton');
    expect(CLIENT_SHELL).not.toContain('VerifyNowHeaderButton');
  });

  it('both roles still have a routed Verification entry that shows the section', () => {
    const APP = read('src/app/App.tsx');
    expect(APP).toContain('<Route path="identity-verification" element={<IdentityVerificationPage />} />');
    expect(APP).toContain('<Route path="verification" element={<IdentityVerificationPage />} />');
  });

  it('the money gate remains deliberately off', async () => {
    expect(KYC_REQUIRED_FOR_ACTIONS).toBe(false);
    await expect(requireKycForAction({ id: 'user-1' })).resolves.toMatchObject({
      verified: true,
      status: 'not_required',
    });
  });
});

describe('the server submission surface is closed', () => {
  it('revokes every verification write RPC from app roles', () => {
    for (const signature of [
      'public.refresh_light_kyc(TEXT)',
      'public.request_phone_otp(TEXT)',
      'public.verify_phone_otp(TEXT, TEXT)',
    ]) {
      expect(MIGRATION).toContain(`REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, anon, authenticated;`);
    }
    expect(MIGRATION).toContain('REVOKE INSERT, UPDATE ON public.identity_verifications FROM authenticated, anon;');
  });

  it('keeps historical rows and never drops the table', () => {
    expect(MIGRATION).not.toMatch(/\bDROP TABLE\b/i);
    expect(MIGRATION).not.toMatch(/\bDELETE FROM public\.identity_verifications\b/i);
    expect(MIGRATION).toContain('Historical rows are retained read-only for audit');
  });

  it('fails the deploy if a submission RPC is still client-callable', () => {
    expect(MIGRATION).toContain("has_function_privilege('authenticated', 'public.refresh_light_kyc(text)', 'EXECUTE')");
    expect(MIGRATION).toContain('verification submission RPC is still callable by clients');
  });
});

describe('the two green marks stay distinct and truthful', () => {
  const VERIFIED_BADGE = read('src/components/VerifiedBadge.tsx');
  const PUBLIC_PROFILE = read('src/pages/PublicFreelancerProfilePage.tsx');
  const SEARCH = read('src/pages/FreelancersSearchPage.tsx');

  it('the account-verified badge exists and is a round green check', () => {
    expect(fs.existsSync(path.join(ROOT, 'src/components/VerifiedBadge.tsx'))).toBe(true);
    expect(VERIFIED_BADGE).toMatch(/rounded-full/);
    expect(VERIFIED_BADGE).toMatch(/bg-emerald-500/);
    expect(VERIFIED_BADGE).toContain('Account verified');
  });

  it('the verified badge never claims KYC or ID verification', () => {
    expect(VERIFIED_BADGE).toMatch(/not a KYC\/ID check/i);
    expect(VERIFIED_BADGE).not.toMatch(/KYC verified/i);
    expect(VERIFIED_BADGE).not.toMatch(/identity document/i);
  });

  it('it is driven by verification_status, never by is_pro', () => {
    expect(VERIFIED_BADGE).toMatch(/verification_status/);
    expect(PUBLIC_PROFILE).toContain("verification_status === 'verified' && <VerifiedBadge");
    expect(SEARCH).toContain("verification_status === 'verified' && <VerifiedBadge");
  });

  it('PRO badge shows PRO and is described as subscription-driven', () => {
    expect(PRO_BADGE).toContain('>PRO<');
    expect(PRO_BADGE).toMatch(/active subscription/i);
    expect(PRO_BADGE).toMatch(/never a ranking boost/i);
    expect(PRO_BADGE).not.toContain('Verified on Growlanzo');
    expect(PRO_BADGE).not.toContain('>VERIFIED<');
  });

  it('public privacy copy no longer claims a Verified badge', () => {
    expect(PRIVACY).not.toMatch(/Verified badge means/i);
    expect(PRIVACY).toMatch(/green PRO badge means an active Premium subscription/i);
  });
});
