import { useCallback, useState } from 'react';
import type { MouseEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { ticketService } from '../lib/supportTicketService';
import { supportMailto } from '../lib/supportEmail';

/**
 * Website "Email support" action.
 *
 * Signed in: create (or reuse) a draft ticket first, then open the mail app
 * with `[GRW-...]` in the subject so the reply lands on that ticket.
 * Signed out: open the mail app with the prebuilt subject and body template.
 * If ticket creation fails, the plain template still opens — no dead end.
 */
export function useEmailSupport(roleOverride?: 'freelancer' | 'client') {
  const { user } = useAuth();
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const role: 'freelancer' | 'client' =
    roleOverride ?? (user?.role === 'client' ? 'client' : 'freelancer');
  const fallbackMailto = supportMailto();

  const openEmailSupport = useCallback(async (event?: MouseEvent) => {
    event?.preventDefault();
    setError('');
    if (!user?.id) {
      window.location.href = supportMailto();
      return;
    }
    setPreparing(true);
    const result = await ticketService.createEmailDraft({
      userId: user.id,
      userRole: role,
    });
    setPreparing(false);
    if (result.success && result.ticket?.ticket_ref) {
      window.location.href = supportMailto({ ticketRef: result.ticket.ticket_ref });
      return;
    }
    setError('Could not prepare a ticket. Opening your email app with the standard support template instead.');
    window.location.href = supportMailto();
  }, [user?.id, role]);

  return { openEmailSupport, preparing, error, fallbackMailto };
}
