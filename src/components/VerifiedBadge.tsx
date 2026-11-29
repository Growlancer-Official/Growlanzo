import { Check } from 'lucide-react';

interface VerifiedBadgeProps {
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  /** Tooltip side: 'top' (default) in-content, 'bottom' inside sticky headers. */
  placement?: 'top' | 'bottom';
  /** 'default' = green circle on light surfaces. 'inverse' = white circle with a
   *  green check, for the emerald profile hero where green-on-green disappears. */
  tone?: 'default' | 'inverse';
}

/**
 * The green round "account verified" badge.
 *
 * What it means (and nothing more): the account holder confirmed their full
 * name, email and phone — the Beta account checks. It is NOT a KYC/ID
 * verification (Aadhaar/PAN/passport are not collected in the Beta), so the
 * tooltip says so explicitly and no copy anywhere may call it KYC.
 *
 * Colour split, so the two green marks never get confused:
 *   • round green check  → account verified (name + email + phone)
 *   • green PRO pill     → active Premium subscription (never a ranking boost)
 *
 * Visibility is decided by the caller from `verification_status === 'verified'`
 * — never from `is_pro`.
 */
export function VerifiedBadge({ size = 'sm', className = '', placement = 'top', tone = 'default' }: VerifiedBadgeProps) {
  const sizes = {
    xs: { circle: 'w-4 h-4', icon: 'w-2.5 h-2.5', tooltip: 'text-xs px-2 py-1' },
    sm: { circle: 'w-5 h-5', icon: 'w-3 h-3', tooltip: 'text-xs px-2.5 py-1' },
    md: { circle: 'w-7 h-7', icon: 'w-4 h-4', tooltip: 'text-xs px-3 py-1.5' },
  }[size];

  const below = placement === 'bottom';
  const skin = tone === 'inverse'
    ? 'bg-white text-emerald-600 ring-2 ring-white/60'
    : 'bg-emerald-500 text-white ring-2 ring-white';

  return (
    <span
      className={`relative group inline-flex items-center justify-center shrink-0 rounded-full shadow-sm ${skin} ${sizes.circle} ${className}`}
      role="img"
      aria-label="Account verified: name, email and phone confirmed"
    >
      <Check className={sizes.icon} strokeWidth={3.5} aria-hidden="true" />

      <span
        role="tooltip"
        className={`pointer-events-none absolute z-50 whitespace-nowrap rounded-lg bg-slate-900 text-white font-semibold normal-case tracking-normal shadow-xl opacity-0 transition-opacity duration-200 group-hover:opacity-100 ${below ? 'right-0 top-full mt-1.5 text-right' : 'left-1/2 -translate-x-1/2 -top-1 -translate-y-full text-center'} ${sizes.tooltip}`}
      >
        Account verified
        <span className="block text-[10px] font-medium opacity-80 normal-case tracking-normal">
          name, email and phone confirmed · not a KYC/ID check
        </span>
        <span className={`absolute border-4 border-transparent ${below ? 'right-2 bottom-full border-b-slate-900' : 'left-1/2 -translate-x-1/2 top-full border-t-slate-900'}`} />
      </span>
    </span>
  );
}

export default VerifiedBadge;
