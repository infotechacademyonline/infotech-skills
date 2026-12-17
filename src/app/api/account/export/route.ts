import { getCurrentUser } from '@/features/auth/server/session';
import { sessions } from '@/features/auth/server/sessions';
import { entitlements } from '@/features/entitlements/server';
import { orders } from '@/features/orders/server';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const user = await getCurrentUser();
  if (!user) {
    return Response.json({ error: 'Sign in required.' }, { status: 401 });
  }

  const [owned, accountOrders, activeSessions] = await Promise.all([
    entitlements().listForUser(user.id),
    orders().listForUserWithItems(user.id, 500),
    sessions().listForUser(user.id),
  ]);

  const payload = {
    exportedAt: new Date().toISOString(),
    profile: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      role: user.role,
    },
    library: owned.map((item) => ({
      product: item.productTitle,
      slug: item.productSlug,
      access: item.access,
      source: item.source,
      endsAt: item.endsAt?.toISOString() ?? null,
      grantedAt: item.createdAt.toISOString(),
    })),
    orders: accountOrders.map((order) => ({
      id: order.id,
      email: order.email,
      status: order.status,
      currency: order.currency,
      subtotalCents: order.subtotalCents,
      discountCents: order.discountCents,
      taxCents: order.taxCents,
      totalCents: order.totalCents,
      createdAt: order.createdAt.toISOString(),
      items: order.items.map((item) => ({
        title: item.productTitle,
        slug: item.productSlug,
        quantity: item.quantity,
        unitAmountCents: item.unitAmountCents,
      })),
    })),
    sessions: activeSessions.map((session) => ({
      device: session.device,
      ipAddress: session.ipAddress,
      signedInAt: session.signedInAt.toISOString(),
      lastSeenAt: session.lastSeenAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      isCurrent: session.isCurrent,
    })),
  };

  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition':
        'attachment; filename="infotech-skills-account.json"',
      'Cache-Control': 'no-store',
    },
  });
}
