/**
 * check-storage.ts
 * Prove a real S3 bucket works, before trusting it with paid files.
 *
 *   pnpm storage:check
 *
 * Why this exists rather than the integration test in
 * src/features/storage: that test always passes an `endpoint`, which
 * makes the adapter use path-style addressing
 * (`s3.amazonaws.com/bucket/key`). Against LocalStack that is
 * required. Against real AWS it is deprecated, so a test that passed
 * that way would be exercising a code path production never takes -
 * and would tell you your bucket works when the thing you actually
 * ship might not.
 *
 * This runs with NO endpoint, which is exactly how the app will be
 * configured in production.
 *
 * It writes one small object and cannot remove it: the adapter has no
 * delete, and the app's credentials deliberately do not grant one.
 * Delete it by hand afterwards if you like; it is a few bytes under
 * the `zz-storage-check/` prefix.
 */
import { createS3Storage } from '../src/features/storage/server/s3.adapter';

type Check = { name: string; why: string };

const CHECKS: Check[] = [];
let failed = 0;

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    console.error(
      `\n${name} is not set. This script talks to a REAL bucket, so it\n` +
        'refuses to fall back to the local one - a check that quietly\n' +
        'passed against LocalStack would be worse than no check.\n',
    );
    process.exit(2);
  }
  return value.trim();
}

function pass(name: string, detail = ''): void {
  console.log(`  ok    ${name}${detail ? ` - ${detail}` : ''}`);
}

function fail(name: string, why: string): void {
  failed += 1;
  CHECKS.push({ name, why });
  console.log(`  FAIL  ${name}`);
}

async function main(): Promise<void> {
  const bucket = required('S3_BUCKET');
  const region = required('S3_REGION');

  const storage = createS3Storage({
    bucket,
    region,
    accessKeyId: required('S3_ACCESS_KEY_ID'),
    secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
    /* No endpoint. This is the production path. */
    endpoint: undefined,
  });

  console.log(`\nChecking s3://${bucket} in ${region}\n`);

  const key = `zz-storage-check/${Date.now()}.txt`;
  const body = new TextEncoder().encode('infotech-skills storage check\n');

  try {
    await storage.put({ key, body, contentType: 'text/plain' });
    pass('upload a file', key);
  } catch (error) {
    fail(
      'upload a file',
      `PutObject was refused: ${(error as Error).message}. The policy ` +
        'needs s3:PutObject on arn:aws:s3:::BUCKET/*',
    );
    report();
    return;
  }

  try {
    const there = await storage.exists(key);
    if (there) pass('see that it is there');
    else
      fail(
        'see that it is there',
        'exists() said false for a file just written',
      );
  } catch (error) {
    fail(
      'see that it is there',
      `HeadObject failed: ${(error as Error).message}`,
    );
  }

  /*
   * The check that actually catches a wrong policy.
   *
   * On real AWS, HeadObject for a key that does not exist answers 404
   * only if the caller may list the bucket. Without s3:ListBucket it
   * answers 403 instead, and the adapter - correctly - treats 403 as
   * a credentials problem and throws. The symptom in production is
   * every missing file reported as a broken bucket.
   *
   * LocalStack does not reproduce this, which is why it has to be
   * checked here against the real thing.
   */
  try {
    const ghost = await storage.exists(
      `zz-storage-check/definitely-not-here-${Date.now()}`,
    );
    if (ghost === false) {
      pass('report a missing file as missing');
    } else {
      fail(
        'report a missing file as missing',
        'exists() said true for a key that was never written',
      );
    }
  } catch (error) {
    fail(
      'report a missing file as missing',
      `it threw instead of returning false: ${(error as Error).message}. ` +
        'This is almost certainly a missing s3:ListBucket on ' +
        'arn:aws:s3:::BUCKET - without it S3 answers 403 rather than 404 ' +
        'for an absent key, and the app cannot tell "not found" from ' +
        '"wrong credentials".',
    );
  }

  try {
    const back = await storage.get(key);
    if (new TextDecoder().decode(back).includes('storage check')) {
      pass('read it back', `${back.byteLength} bytes`);
    } else {
      fail('read it back', 'the bytes that came back were not the bytes sent');
    }
  } catch (error) {
    fail('read it back', `GetObject failed: ${(error as Error).message}`);
  }

  let url = '';
  try {
    url = await storage.signedDownloadUrl({ key, expiresInSeconds: 60 });
    pass('sign a download link');
  } catch (error) {
    fail('sign a download link', (error as Error).message);
  }

  if (url) {
    /* A signed url that cannot be fetched is the failure a buyer meets. */
    const response = await fetch(url);
    if (response.ok) pass('fetch that link', `HTTP ${response.status}`);
    else
      fail(
        'fetch that link',
        `HTTP ${response.status}. The signature was made, but S3 would not ` +
          'honour it - usually a region mismatch between S3_REGION and the ' +
          "bucket's real region.",
      );
  }

  /*
   * These files are paid products. A bucket that serves them without a
   * signature means anyone who learns a key can take the lot, and
   * nothing in the application would ever notice.
   */
  const naked = `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
  const open = await fetch(naked).catch(() => null);
  if (open?.ok) {
    fail(
      'refuse an UNSIGNED request',
      'the object was served with no signature at all. The bucket is ' +
        'public: turn on Block Public Access and remove any public ' +
        'bucket policy. Every workbook in it can be taken by anyone who ' +
        'guesses a key.',
    );
  } else {
    pass(
      'refuse an unsigned request',
      `HTTP ${open ? open.status : 'blocked'}`,
    );
  }

  report();
}

function report(): void {
  if (failed === 0) {
    console.log('\nThe bucket is ready.\n');
    process.exit(0);
  }
  console.log(`\n${failed} check(s) failed:\n`);
  for (const check of CHECKS)
    console.log(`  ${check.name}\n    ${check.why}\n`);
  process.exit(1);
}

main().catch((error: unknown) => {
  console.error('\nThe check could not run at all:\n', error);
  process.exit(2);
});
