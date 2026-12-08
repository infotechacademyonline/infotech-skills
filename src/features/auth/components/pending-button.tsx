'use client';

/**
 * pending-button.tsx
 * A submit button that disables itself while its form is in flight.
 * Called by: the active-sessions list.
 *
 * This is the ONLY client component in the session-management feature,
 * and it exists for one reason: ending a session is not instant, and a
 * button that looks idle while the request is in flight gets pressed
 * again. Two "end this session" posts is harmless; the habit it teaches
 * is not.
 *
 * `useFormStatus` must be called from a component INSIDE the <form>, not
 * from the component that renders the form - it reads the status of the
 * nearest form above it. That constraint is the whole reason this is a
 * separate file rather than a few lines in session-list.tsx.
 *
 * Everything else here works with JavaScript switched off: the form posts
 * to the Server Action the ordinary way. This button then degrades to a
 * plain submit button, which is exactly right.
 */

import { useFormStatus } from 'react-dom';
import { type ButtonVariant, buttonClasses } from '@/components/ui/button';

export function PendingButton({
  children,
  pendingLabel,
  variant = 'outline',
  className,
}: {
  children: React.ReactNode;
  /** What to say while the form is submitting, e.g. "Ending…". */
  pendingLabel: string;
  variant?: ButtonVariant;
  className?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className={buttonClasses(
        variant,
        'sm',
        /* cn() is tailwind-merge-backed, and buttonClasses passes this
           through it, so a caller's class genuinely replaces a conflicting
           one rather than racing it in the stylesheet. */
        `disabled:cursor-not-allowed disabled:opacity-60 ${className ?? ''}`,
      )}
    >
      {pending ? pendingLabel : children}
    </button>
  );
}
