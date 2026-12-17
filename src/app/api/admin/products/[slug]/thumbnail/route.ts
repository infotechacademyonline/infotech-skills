import { getDb } from '@/db';
import { requireEditor } from '@/features/admin/server/guard';
import { createAdminProductsRepository } from '@/features/admin/server/products';
import { thumbnailKey } from '@/features/storage';
import { storage, storageIsConfigured } from '@/features/storage/server';

const MAX_BYTES = 8 * 1024 * 1024;

function bad(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

function extension(file: File): 'jpg' | 'png' | 'webp' | null {
  const name = file.name.toLowerCase();
  if (file.type === 'image/png' && name.endsWith('.png')) return 'png';
  if (
    (file.type === 'image/jpeg' || file.type === 'image/jpg') &&
    (name.endsWith('.jpg') || name.endsWith('.jpeg'))
  ) {
    return 'jpg';
  }
  if (file.type === 'image/webp' && name.endsWith('.webp')) return 'webp';
  return null;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await requireEditor();

  if (!storageIsConfigured()) {
    return bad(503, 'Image storage is not configured on this deployment.');
  }

  const { slug } = await context.params;
  const form = await request.formData();
  const file = form.get('thumbnail');

  if (!(file instanceof File) || file.size === 0) {
    return bad(400, 'Choose a thumbnail image.');
  }

  if (file.size > MAX_BYTES) {
    return bad(413, 'Thumbnail images must be 8 MB or smaller.');
  }

  const ext = extension(file);
  if (!ext) {
    return bad(415, 'Use a JPG, PNG, or WebP thumbnail.');
  }

  const db = getDb();
  const repository = createAdminProductsRepository(db);
  const product = await repository.detail(slug);
  if (!product) return bad(404, 'Product not found.');

  const body = new Uint8Array(await file.arrayBuffer());
  const key = thumbnailKey({ productId: product.id, extension: ext });
  await storage().put({
    key,
    body,
    contentType: file.type,
  });

  if (!(await storage().exists(key))) {
    return bad(502, 'The thumbnail upload could not be confirmed.');
  }

  await repository.setThumbnailKey(product.id, key);
  return Response.json({ status: 'ready' });
}
