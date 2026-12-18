/**
 * audit.service.test.ts
 * What gets written, and what the caller is forced to say.
 *
 * The integration test proves the database refuses to forget. This one
 * covers the decisions made before the insert: the secret check, the
 * actor snapshot, and the cap on how much of a table that only grows can
 * be asked for at once.
 */
import { describe, expect, it, vi } from 'vitest';
import { createAuditService } from './audit.service';

function serviceWith() {
  const record = vi.fn(async (event: Record<string, unknown>) => ({
    id: 'audit-1',
    createdAt: new Date('2026-12-11T12:00:00Z'),
    ...event,
  }));

  const list = vi.fn(async (_input: { limit: number }) => ({
    events: [],
    more: false,
  }));

  const search = vi.fn(async (_input: { limit: number; offset: number }) => ({
    events: [],
    total: 0,
  }));

  return {
    record,
    list,
    search,
    service: createAuditService({ record, list, search }),
  };
}

const ACTOR = {
  id: '01a264d6-06ba-735e-b731-9c091acac2ed',
  email: 'editor@infotechskills.test',
  role: 'editor',
};

describe('recording what someone did', () => {
  it('copies who they were, rather than only pointing at them', async () => {
    const { service, record } = serviceWith();

    await service.record({
      actor: ACTOR,
      action: 'version.published',
      subject: { type: 'version', id: 'ver-1' },
      summary: 'Published 2.0',
      details: { versionLabel: '2.0' },
    });

    /*
     * Email and role are stored as they were AT THE TIME. A join would
     * answer "who is this user now", and the question an audit log has
     * to answer is "who did this then".
     */
    expect(record).toHaveBeenCalledWith({
      actorId: ACTOR.id,
      actorEmail: 'editor@infotechskills.test',
      actorRole: 'editor',
      action: 'version.published',
      subjectType: 'version',
      subjectId: 'ver-1',
      summary: 'Published 2.0',
      details: { versionLabel: '2.0' },
    });
  });

  it('accepts an actor with no user row, for things the system did', async () => {
    const { service, record } = serviceWith();

    await service.record({
      actor: { id: null, email: 'stripe@webhook', role: 'system' },
      action: 'order.refunded',
      subject: { type: 'order', id: 'ord-1' },
      summary: 'Refunded by Stripe',
    });

    expect(record.mock.calls[0]?.[0]?.actorId).toBeNull();
  });

  it('writes null details rather than undefined', async () => {
    const { service, record } = serviceWith();

    await service.record({
      actor: ACTOR,
      action: 'product.created',
      subject: { type: 'product', id: 'prod-1' },
      summary: 'Created a workbook',
    });

    /* A column that is sometimes absent and sometimes null is two
       states where one will do. */
    expect(record.mock.calls[0]?.[0]?.details).toBeNull();
  });

  it('refuses a secret BEFORE the insert, not after', async () => {
    const { service, record } = serviceWith();

    await expect(
      service.record({
        actor: ACTOR,
        action: 'user.role-changed',
        subject: { type: 'user', id: 'user-1' },
        summary: 'Promoted',
        details: { sessionToken: 'abc' },
      }),
    ).rejects.toThrow(/looks like a secret/i);

    /*
     * Nothing reached the table. It could never have been removed if it
     * had - the triggers forbid deleting - which is exactly why the
     * order of these two operations matters.
     */
    expect(record).not.toHaveBeenCalled();
  });
});

describe('reading the log back', () => {
  it('asks for a sensible page by default', async () => {
    const { service, list } = serviceWith();

    await service.list();

    expect(list.mock.calls[0]?.[0]?.limit).toBe(50);
  });

  it('caps what one page can ask for', async () => {
    const { service, list } = serviceWith();

    await service.list({ limit: 10_000 });

    /* This table only grows. A page that asks for everything is asking
       for millions of rows a year from now. */
    expect(list.mock.calls[0]?.[0]?.limit).toBe(200);
  });

  it('will not be asked for nothing', async () => {
    const { service, list } = serviceWith();

    await service.list({ limit: 0 });

    expect(list.mock.calls[0]?.[0]?.limit).toBe(1);
  });

  it('passes a subject filter through', async () => {
    const { service, list } = serviceWith();

    await service.list({ subject: { type: 'order', id: 'ord-1' } });

    expect(list.mock.calls[0]?.[0]).toMatchObject({
      subject: { type: 'order', id: 'ord-1' },
    });
  });
});

describe('the staff audit search', () => {
  it('defaults to everything, no term, first page', () => {
    const { service, search } = serviceWith();

    service.search();

    expect(search).toHaveBeenCalledWith({
      category: 'everything',
      query: '',
      limit: 50,
      offset: 0,
    });
  });

  it('caps the page size', () => {
    const { service, search } = serviceWith();

    service.search({ limit: 100_000 });

    /* This table only grows. A page that asks for everything is one
       day asking for millions of rows. */
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 200 }),
    );
  });

  it('refuses a page size below one', () => {
    const { service, search } = serviceWith();

    service.search({ limit: 0 });

    /* limit 0 reaches Postgres as "return nothing", which reads as an
       empty log rather than as a bad request. */
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ limit: 1 }));
  });

  it('refuses a negative offset', () => {
    const { service, search } = serviceWith();

    service.search({ offset: -40 });

    expect(search).toHaveBeenCalledWith(expect.objectContaining({ offset: 0 }));
  });

  it('passes a category and term through untouched', () => {
    const { service, search } = serviceWith();

    service.search({ category: 'payments', query: 'ISK-10486', offset: 25 });

    expect(search).toHaveBeenCalledWith({
      category: 'payments',
      query: 'ISK-10486',
      limit: 50,
      offset: 25,
    });
  });
});
