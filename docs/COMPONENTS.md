# Growlanzo Shared Components

Index of shared UI in `src/components/`. Use these instead of building new ones.

## Primitives
- `Button` — primary/secondary/ghost variants; sizes sm/md/lg.
- `Modal` / `ModalShell` — overlay, scroll lock, focus trap, `aria-label="Close modal"`.
- `Toast` / `ToastProvider` — in-app notifications, `aria-label="Dismiss notification"`.
- `ConfirmModal` — confirm/cancel with loading state.
- `EmptyState` — empty list placeholder.
- `LoadingSkeleton` / `RouteFallback` / `PageSkeleton` — loading states.
- `ErrorBoundary` — route-level error fallback.

## Layout
- `MainLayout` (public), `DashboardLayout` (freelancer), `ClientDashboardLayout`, `AdminDashboardLayout`, `AdminAuthGuard`.

## Forms
- `OAuthButtons`, `SignupModal`, `LoginModal`, `ReauthDialog`, `CountrySelect`, `CategoryPicker`, `ImageUpload`.

## Domain
- `AIChatSupport`, `AIGenerateModal`, `ChatInfo`, `ProBadge`, `GrowCoinBadge`, `ReferralInviteCard`, `PlatformReviewsSection`, `SupportReviewPanel`, `EscrowPayPalPayment`, `RazorpayCheckout`, `PayPalCheckout`.

## Rules
- Never use `alert()` or `window.confirm()`; use `Toast` / `ConfirmModal`.
- Icon-only buttons must have `aria-label`.
- Touch targets: min 44x44px on mobile.
- All money values derived server-side; components only display.
"