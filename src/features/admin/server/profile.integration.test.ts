/**
 * profile.integration.test.ts
 * The My profile saves, against real Postgres.
 *
 * The one that matters is the first: `name` and the two split columns
 * have to stay in step, because Better Auth reads `name` for the emails
 * it sends while this screen only ever shows the split. A mock cannot
 * catch them drifting apart - only reading the row back can.
 */
import { existsSync } from 'node:fs';
import { like } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDbClient, type Db } from '@/db/client';
import { users } from '@/db/schema';
import { createAdminProfileRepository, displayName } from './profile';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

const DATABASE_URL = process.env.DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;

const PREFIX = 'zz-profile';
const EMAIL = `${PREFIX}@local.test`;

let connection: ReturnType<typeof createDbClient> | undefined;
let db: Db;
let repository: ReturnType<typeof createAdminProfileRepository>;
let userId: string;

async function wipe(): Promise<void> {
  await db.delete(users).where(like(users.email, `${PREFIX}%`));
}

describeIfDb('the profile screen saves', () => {
  beforeAll(async () => {
    connection = createDbClient(DATABASE_URL as string);
    db = connection.db;
    repository = createAdminProfileRepository(db);
    await wipe();
  });

  afterAll(async () => {
    if (!connection) return;
    await wipe();
    await connection.sql.end();
  });

  beforeEach(async () => {
    await wipe();
    const [row] = await db
      .insert(users)
      .values({
        email: EMAIL,
        name: 'Omowale Biobaku',
        role: 'admin',
        emailVerified: true,
      })
      .returning({ id: users.id });
    if (!row) throw new Error('fixture user was not created');
    userId = row.id;
  });

  it('keeps name in step with the two boxes the screen edits', async () => {
    await repository.updatePersonalDetails(userId, {
      firstName: 'Taiwo',
      lastName: 'Odunaike',
      timeZone: 'Africa/Lagos',
    });

    const profile = await repository.get(userId);
    expect(profile?.firstName).toBe('Taiwo');
    expect(profile?.lastName).toBe('Odunaike');

    /*
     * The one that would rot silently. Better Auth puts `name` in the
     * emails it sends, so a save that updated only the split columns
     * would address this person by their old name for ever.
     */
    expect(profile?.name).toBe('Taiwo Odunaike');
  });

  it('leaves no trailing space when somebody has one name', async () => {
    await repository.updatePersonalDetails(userId, {
      firstName: 'Prince',
      lastName: '',
      timeZone: null,
    });

    const profile = await repository.get(userId);
    expect(profile?.name).toBe('Prince');
    /* Empty, not '' stored as a surname nobody has. */
    expect(profile?.lastName).toBeNull();
  });

  it('does not touch the email or the role', async () => {
    await repository.updatePersonalDetails(userId, {
      firstName: 'Taiwo',
      lastName: 'Odunaike',
      timeZone: null,
    });

    const profile = await repository.get(userId);
    /*
     * The screen locks the email box and says only an admin can change
     * it. This is the half of that promise that holds when the lock is
     * removed with the browser's dev tools.
     */
    expect(profile?.email).toBe(EMAIL);
    expect(profile?.role).toBe('admin');
  });

  it('starts everyone on the defaults the design shows', async () => {
    const profile = await repository.get(userId);

    expect(profile?.notifications).toEqual({
      orderPaid: true,
      paymentFailed: true,
      reviewPending: true,
      refundRequested: true,
      /* The only one off in the design. */
      weeklySummary: false,
    });
    expect(profile?.appearance).toBe('auto');
  });

  it('saves the five switches as a set', async () => {
    await repository.updateNotifications(userId, {
      orderPaid: false,
      paymentFailed: true,
      reviewPending: false,
      refundRequested: true,
      weeklySummary: true,
    });

    const profile = await repository.get(userId);
    expect(profile?.notifications).toEqual({
      orderPaid: false,
      paymentFailed: true,
      reviewPending: false,
      refundRequested: true,
      weeklySummary: true,
    });
  });

  it('saves the appearance choice', async () => {
    await repository.updateAppearance(userId, 'dark');
    expect((await repository.get(userId))?.appearance).toBe('dark');
  });

  it('returns null for somebody who is not there', async () => {
    expect(
      await repository.get('01a20000-0000-7000-8000-000000000000'),
    ).toBeNull();
  });
});

describe('displayName', () => {
  it('joins the parts without leaving gaps', () => {
    expect(displayName('Taiwo', 'Odunaike')).toBe('Taiwo Odunaike');
    expect(displayName('Prince', '')).toBe('Prince');
    expect(displayName('', 'Biobaku')).toBe('Biobaku');
    expect(displayName('  Ada  ', '  Lovelace ')).toBe('Ada Lovelace');
  });
});
