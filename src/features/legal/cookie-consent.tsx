'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { buttonClasses } from '@/components/ui/button';

const CONSENT_KEY = 'isk-cookie-consent-v1';

export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(window.localStorage.getItem(CONSENT_KEY) === null);
  }, []);

  function choose(value: 'accepted' | 'rejected') {
    window.localStorage.setItem(CONSENT_KEY, value);
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <aside
      className="border-border-default bg-bg-raised fixed inset-x-3 bottom-3 z-40 rounded-2xl border p-4 shadow-xl sm:inset-x-auto sm:right-6 sm:max-w-md"
      aria-label="Cookie preferences"
    >
      <p className="text-fg text-sm font-semibold">Your privacy choices</p>
      <p className="text-fg-muted mt-1 text-xs leading-relaxed">
        We use essential storage to keep the site working. Optional analytics
        will stay off unless you choose to allow them. Read the{' '}
        <Link href="/cookies" className="text-accent underline">
          cookie policy
        </Link>
        .
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => choose('rejected')}
          className={buttonClasses('secondary', 'sm', undefined, 'pill')}
        >
          Reject non-essential
        </button>
        <button
          type="button"
          onClick={() => choose('accepted')}
          className={buttonClasses('primary', 'sm', undefined, 'pill')}
        >
          Allow optional
        </button>
      </div>
    </aside>
  );
}
