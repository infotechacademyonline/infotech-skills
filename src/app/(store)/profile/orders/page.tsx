/** Canonical orders route under the profile area. */
import type { Metadata } from 'next';
import OrdersPage from '../../account/orders/page';

export const metadata: Metadata = {
  title: 'Your orders',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default OrdersPage;
