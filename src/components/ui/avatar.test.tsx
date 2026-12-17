/**
 * avatar.test.tsx
 * Initials, names, and the stack.
 *
 * The case that matters here is the EMPTY STRING. `name ?? email` is the
 * obvious way to name somebody and it is wrong, because `??` only
 * catches null and undefined - and the sign-up form does not insist on a
 * name, so '' is everywhere in the real table. The first version of the
 * dashboard shipped that bug and rendered three order rows with a blank
 * where the customer should be. These tests are why it cannot come back.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar, AvatarStack, displayNameOf, initialsOf } from './avatar';

describe('displayNameOf', () => {
  it('uses the name when there is one', () => {
    expect(displayNameOf('Marcus Reed', 'm@example.test')).toBe('Marcus Reed');
  });

  it('falls back to the email for an EMPTY name, not just a null one', () => {
    /* The bug this file exists for. */
    expect(displayNameOf('', 'm@example.test')).toBe('m@example.test');
    expect(displayNameOf('   ', 'm@example.test')).toBe('m@example.test');
    expect(displayNameOf(null, 'm@example.test')).toBe('m@example.test');
  });

  it('never returns an empty string', () => {
    for (const name of ['', '  ', null]) {
      expect(displayNameOf(name, 'someone@example.test')).not.toBe('');
    }
  });
});

describe('initialsOf', () => {
  it('takes the first and last initial of a full name', () => {
    expect(initialsOf('Marcus Reed', 'x@example.test')).toBe('MR');
    expect(initialsOf('Omowale Biobaku', 'x@example.test')).toBe('OB');
  });

  it('takes one letter from a single-word name', () => {
    expect(initialsOf('Prince', 'x@example.test')).toBe('P');
  });

  it('skips the middle name rather than showing three letters', () => {
    expect(initialsOf('Ada King Lovelace', 'x@example.test')).toBe('AL');
  });

  it('reads a dotted email as two initials', () => {
    /* "marcus.reed" is MR, not MA - the dot is a word break. */
    expect(initialsOf(null, 'marcus.reed@example.test')).toBe('MR');
    expect(initialsOf('', 'aisha_bello@example.test')).toBe('AB');
    expect(initialsOf(null, 'daniel-ortiz@example.test')).toBe('DO');
  });

  it('falls back to two letters of a plain email', () => {
    expect(initialsOf(null, 'grace@example.test')).toBe('GR');
  });

  it('never returns an empty label', () => {
    expect(initialsOf(null, '@example.test')).not.toBe('');
  });
});

describe('Avatar', () => {
  it('gives one person the same colour every time', () => {
    const first = render(<Avatar name="Marcus" email="m@example.test" />);
    const second = render(<Avatar name="Marcus" email="m@example.test" />);

    /*
     * A random colour per render would make a list of people shimmer on
     * every reload and defeat the only job the colour has.
     */
    expect(first.container.firstElementChild?.className).toBe(
      second.container.firstElementChild?.className,
    );
  });

  it('is hidden from screen readers, because the name is already there', () => {
    const { container } = render(<Avatar name="Marcus" email="m@x.test" />);

    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe(
      'true',
    );
  });
});

describe('AvatarStack', () => {
  it('shows the real remaining count, not the number of circles', () => {
    render(
      <AvatarStack
        label="9 new customers"
        total={9}
        people={[
          { name: 'A B', email: 'a@x.test' },
          { name: 'C D', email: 'c@x.test' },
          { name: 'E F', email: 'e@x.test' },
        ]}
      />,
    );

    /* Nine people, three drawn, so six are left over. */
    expect(screen.getByText('+6')).toBeTruthy();
  });

  it('shows no overflow chip when everybody is drawn', () => {
    render(
      <AvatarStack
        label="2 new customers"
        total={2}
        people={[
          { name: 'A B', email: 'a@x.test' },
          { name: 'C D', email: 'c@x.test' },
        ]}
      />,
    );

    expect(screen.queryByText(/^\+/)).toBeNull();
  });

  it('draws nothing at all when nobody signed up', () => {
    const { container } = render(
      <AvatarStack label="none" total={0} people={[]} />,
    );

    expect(container.firstChild).toBeNull();
  });
});
