import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { products } from '@/db/schema';
import { storage, storageIsConfigured } from '@/features/storage/server';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  if (!storageIsConfigured())
    return new Response('Not found.', { status: 404 });

  const { slug } = await context.params;
  const [product] = await getDb()
    .select({ thumbnailKey: products.thumbnailKey })
    .from(products)
    .where(eq(products.slug, slug))
    .limit(1);

  if (!product?.thumbnailKey)
    return new Response('Not found.', { status: 404 });

  const url = await storage().signedDownloadUrl({
    key: product.thumbnailKey,
    expiresInSeconds: 900,
  });

  return new Response(null, {
    status: 302,
    headers: {
      Location: url,
      'Cache-Control': 'public, max-age=300',
    },
  });
}
