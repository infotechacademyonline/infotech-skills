/**
 * storage.integration.test.ts
 * The bucket adapter against a real S3 API, not a mock of one.
 *
 * Why this cannot be a unit test: every property worth having here is
 * enforced by the SERVER, not by our code. Whether a signature holds,
 * whether an expiry is respected, whether a tampered URL is refused - a mock
 * would answer whatever we told it to and prove none of it. The whole reason
 * `docker-compose.yml` runs an S3 API locally is so these five assertions
 * can be real.
 *
 * It also pins down something discovered the hard way, recorded here so
 * nobody has to rediscover it: LocalStack skips signature validation unless
 * `S3_SKIP_SIGNATURE_VALIDATION=0`, and it only knows the secret for the
 * `test`/`test` credential pair. With the flag off, the expiry test passes
 * while proving nothing; with other credentials, a VALID signed URL is
 * refused.
 *
 * Isolation: every key is prefixed `zz-sto-` and nothing here lists or
 * deletes anything outside that prefix, so a seeded workbook in the same
 * bucket is untouched.
 */
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { beforeAll, describe, expect, it } from 'vitest';
import { isSafeStorageKey } from '../keys';
import { createS3Storage } from './s3.adapter';
import {
  SIGNED_URL_MAX_SECONDS,
  StorageError,
  type StoragePort,
} from './storage.port';

if (existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

/*
 * Development defaults rather than required variables. The app itself needs
 * S3_* set (from 4.2, when a route depends on it), but this test's job is to
 * describe the container `docker compose up` already started - so it should
 * not fail because nobody has edited .env.local yet.
 */

/*
 * `??` is the wrong operator for reading a .env file and this is why: an
 * unset variable is undefined, but a variable WRITTEN AND LEFT BLANK -
 * `S3_BUCKET=`, as the template ships - is the empty string, which `??`
 * happily keeps. The first run of this test failed with "No value provided
 * for input HTTP label: Bucket" for exactly that reason. A placeholder line
 * in a config file is not a value.
 */
function fromEnv(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value.trim() === '' ? fallback : value;
}

const ENDPOINT = fromEnv('S3_ENDPOINT', 'http://localhost:4566');
const BUCKET = fromEnv('S3_BUCKET', 'isk-workbooks');
const ACCESS_KEY = fromEnv('S3_ACCESS_KEY_ID', 'test');
const SECRET_KEY = fromEnv('S3_SECRET_ACCESS_KEY', 'test');

let reachable = false;

/**
 * Patient on purpose, and tried twice.
 *
 * This asks "is anything listening", not "is it quick". A three-second
 * probe answered that question wrongly on a busy laptop: LocalStack was
 * healthy and replying in 0.2 s a moment later, but the whole suite was
 * cold-loading native modules across every worker at once, and the probe
 * timed out - failing this test and the one after it, for a reason that
 * had nothing to do with storage.
 *
 * A timeout tight enough to depend on what else is running tests the
 * machine. Fifteen seconds twice still says "nothing is there" quickly
 * enough to be useful when the container really is down.
 */
beforeAll(async () => {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(`${ENDPOINT}/${BUCKET}`, {
        signal: AbortSignal.timeout(15_000),
      });

      /* Any answer at all means something is listening and the bucket
         exists. */
      if (response.status < 500) {
        reachable = true;
        return;
      }
    } catch {
      /* Try once more before calling it absent. */
    }
  }

  reachable = false;
}, 40_000);

const prefix = `zz-sto/${Date.now()}`;

function storageFor(): StoragePort {
  return createS3Storage({
    bucket: BUCKET,
    region: fromEnv('S3_REGION', 'us-east-1'),
    accessKeyId: ACCESS_KEY,
    secretAccessKey: SECRET_KEY,
    endpoint: ENDPOINT,
  });
}

describe('the private bucket', () => {
  it('is reachable, or every test below is meaningless', () => {
    expect(
      reachable,
      `No S3 API answered at ${ENDPOINT}. Run: docker compose up -d storage storage-init`,
    ).toBe(true);
  });

  it('stores an object and then finds it', async () => {
    const storage = storageFor();
    const key = `${prefix}/stored.txt`;

    await storage.put({
      key,
      body: 'a workbook, pretend',
      contentType: 'text/plain',
    });

    expect(await storage.exists(key)).toBe(true);
  });

  it('says a missing object is missing, rather than throwing', async () => {
    /*
     * The distinction the adapter is written around: 404 means absent and
     * is an answer, while anything else means the bucket could not be
     * asked and must not be reported as "the file is gone".
     */
    expect(await storageFor().exists(`${prefix}/never-written.txt`)).toBe(
      false,
    );
  });

  /*
   * The 403-versus-404 branch, tested against a server that answers a fixed
   * status rather than against the emulator.
   *
   * The first attempt pointed a deliberately wrong secret at LocalStack and
   * expected a 403. It returned `true`: LocalStack validates presigned URL
   * signatures (which the tests above rely on) but accepts a bad SigV4
   * signature on an ordinary SDK call, so the branch was unreachable that
   * way. Rather than keep a test that measured the emulator's leniency,
   * this one measures OUR code - which is where the decision lives.
   */
  describe('when the bucket answers something other than 200', () => {
    async function storageAnswering(status: number): Promise<{
      storage: StoragePort;
      close: () => Promise<void>;
    }> {
      const server = createServer((_request, response) => {
        response.writeHead(status);
        response.end();
      });

      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      );
      const address = server.address() as AddressInfo;

      return {
        storage: createS3Storage({
          bucket: BUCKET,
          region: 'us-east-1',
          accessKeyId: 'test',
          secretAccessKey: 'test',
          endpoint: `http://127.0.0.1:${address.port}`,
        }),
        close: () =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
          }),
      };
    }

    it('reports 404 as "the object is not there"', async () => {
      const { storage, close } = await storageAnswering(404);
      try {
        expect(await storage.exists('workbooks/a/b/file.pdf')).toBe(false);
      } finally {
        await close();
      }
    });

    it('refuses to call 403 a missing object', async () => {
      /*
       * THE assertion. 403 means our credentials or policy are wrong, and
       * flattening it to false would turn a total outage into "every
       * workbook is missing" - on the one path that decides whether to
       * promise somebody a download.
       */
      const { storage, close } = await storageAnswering(403);
      try {
        await expect(
          storage.exists('workbooks/a/b/file.pdf'),
        ).rejects.toBeInstanceOf(StorageError);
      } finally {
        await close();
      }
    });
  });

  it('reads an object back byte for byte', async () => {
    const storage = storageFor();
    const key = `${prefix}/readable.bin`;

    /* Bytes that are not text, because a workbook is not text: a
       round-trip through a string encoding would quietly corrupt a PDF
       and every assertion about its content would still pass. */
    const body = new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x80, 0x0a,
    ]);

    await storage.put({ key, body, contentType: 'application/pdf' });

    expect(Buffer.from(await storage.get(key)).equals(Buffer.from(body))).toBe(
      true,
    );
  });

  it('refuses to read an object that is not there, as a missing one', async () => {
    const storage = storageFor();

    await expect(
      storage.get(`${prefix}/never-written.pdf`),
    ).rejects.toMatchObject({ code: 'ISK-STO-404' });
  });

  it('mints a URL that downloads the object', async () => {
    const storage = storageFor();
    const key = `${prefix}/downloadable.txt`;
    await storage.put({ key, body: 'the bytes', contentType: 'text/plain' });

    const url = await storage.signedDownloadUrl({ key, expiresInSeconds: 60 });
    const response = await fetch(url);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('the bytes');
  });

  it('refuses a URL whose signature has been edited', async () => {
    const storage = storageFor();
    const key = `${prefix}/tamper.txt`;
    await storage.put({ key, body: 'secret', contentType: 'text/plain' });

    const url = await storage.signedDownloadUrl({ key, expiresInSeconds: 60 });

    /* One character of the signature, which is one character too many. */
    const tampered = url.replace(
      /(X-Amz-Signature=)(.)/,
      (_whole, label: string, first: string) =>
        `${label}${first === 'a' ? 'b' : 'a'}`,
    );

    expect(tampered).not.toBe(url);
    expect((await fetch(tampered)).status).toBe(403);
  });

  it('refuses a URL that has expired', async () => {
    const storage = storageFor();
    const key = `${prefix}/expiring.txt`;
    await storage.put({ key, body: 'secret', contentType: 'text/plain' });

    /*
     * Two URLs, because one cannot prove both halves without a race.
     *
     * This test used to sign a single URL for one second and assert it
     * fetched 200 before expiry. Under the full suite - fifty workers
     * on one laptop - that second is sometimes gone before the fetch
     * leaves, and the test fails claiming expiry is broken when the
     * machine was simply busy. It failed exactly that way today.
     *
     * So: a comfortable URL proves a signature is accepted, and a
     * one-second URL proves expiry is enforced. The remaining timing
     * dependence only ever errs toward MORE expired, which is the
     * direction the assertion wants.
     */
    const live = await storage.signedDownloadUrl({ key, expiresInSeconds: 60 });
    expect((await fetch(live)).status).toBe(200);

    const url = await storage.signedDownloadUrl({ key, expiresInSeconds: 1 });

    await new Promise((resolve) => setTimeout(resolve, 2200));

    /*
     * ...and not in two seconds. This is THE assertion of the feature: a
     * download link is a bearer token in a string, and the only thing
     * limiting the damage of a leaked one is that it stops working.
     */
    expect((await fetch(url)).status).toBe(403);
  }, 15_000);

  it('clamps a wildly long expiry instead of honouring it', async () => {
    const storage = storageFor();
    const key = `${prefix}/clamped.txt`;
    await storage.put({ key, body: 'x', contentType: 'text/plain' });

    const url = await storage.signedDownloadUrl({
      key,
      expiresInSeconds: 60 * 60 * 24 * 7,
    });

    /* The lifetime is in the signed query string, so it can be read back. */
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe(
      String(SIGNED_URL_MAX_SECONDS),
    );
  });

  it('asks the bucket to send a filename, and signs that too', async () => {
    const storage = storageFor();
    const key = `${prefix}/named.txt`;
    await storage.put({ key, body: 'x', contentType: 'text/plain' });

    const url = await storage.signedDownloadUrl({
      key,
      filename: 'TRACE Workbook v1.2.pdf',
      expiresInSeconds: 60,
    });

    const response = await fetch(url);
    expect(response.headers.get('content-disposition')).toContain(
      'TRACE Workbook v1.2.pdf',
    );

    /*
     * And the filename cannot be changed by whoever holds the link: it is
     * part of what was signed, so editing it invalidates the signature.
     */
    const renamed = url.replace(
      'TRACE%20Workbook%20v1.2.pdf',
      'something-else.pdf',
    );
    expect((await fetch(renamed)).status).toBe(403);
  });

  it('refuses an unsafe key before any request is made', async () => {
    const storage = storageFor();
    const key = 'workbooks/../../etc/passwd';

    expect(isSafeStorageKey(key)).toBe(false);

    await expect(storage.signedDownloadUrl({ key })).rejects.toBeInstanceOf(
      StorageError,
    );
    await expect(
      storage.put({ key, body: 'x', contentType: 'text/plain' }),
    ).rejects.toThrow(/ISK-STO-400|not one this store will use/);
  });

  /*
   * A measurement, not a requirement, and written so it fails only if the
   * answer becomes something nobody expected.
   *
   * A real private S3 bucket answers 403 to an unsigned request. LocalStack
   * answers 200, and neither S3_SKIP_SIGNATURE_VALIDATION=0 nor
   * ENFORCE_IAM=1 changes it - both measured. So the property "the bucket
   * itself refuses anonymous reads" is NOT provable locally; it is an AWS
   * bucket policy, written in Terraform in phase 5.
   *
   * This test exists so that the gap is visible in the suite rather than
   * only in a document, and so that a 500 or a hang here is still a
   * failure.
   */
  it('records what an unsigned request does here, whatever that is', async () => {
    const storage = storageFor();
    const key = `${prefix}/unsigned.txt`;
    await storage.put({ key, body: 'x', contentType: 'text/plain' });

    const status = (await fetch(`${ENDPOINT}/${BUCKET}/${key}`)).status;

    /* 403 on a real private bucket, 200 on LocalStack. Both are known. */
    expect([200, 403]).toContain(status);
    /*
     * An explicit timeout, because the default five seconds turned out to
     * be a bet on how busy the machine is. This test does a bucket write
     * and an unsigned fetch, and since 4.5b the suite also renders PDFs in
     * parallel workers - seconds of CPU each. It started failing roughly
     * one run in three, on timing alone, with nothing wrong.
     *
     * The thing being asserted is what the bucket ANSWERS, not how
     * quickly. A timeout tight enough to depend on what else is running
     * tests the laptop, not the code.
     */
  }, 30_000);
});

/**
 * The two-endpoint case, which needs no bucket at all: presigning is pure
 * computation, so these assertions are about what the URL SAYS.
 *
 * Added when 4.2 put the application in Docker. Inside compose the app
 * reaches the bucket at `storage:4566` while the customer's browser knows
 * only `localhost:4566`, and the tempting fix - sign once, then rewrite the
 * host - cannot work: a SigV4 signature covers the Host header, so a
 * rewritten URL is a broken one. It has to be signed for the host the
 * client will use.
 */
describe('signing for a host we do not ourselves talk to', () => {
  const base = {
    bucket: 'isk-workbooks',
    region: 'us-east-1',
    accessKeyId: 'test',
    secretAccessKey: 'test',
  };

  it('puts the public endpoint in the URL, not the internal one', async () => {
    const split = createS3Storage({
      ...base,
      endpoint: 'http://storage:4566',
      publicEndpoint: 'http://localhost:4566',
    });

    const url = new URL(
      await split.signedDownloadUrl({ key: 'workbooks/a/b/file.pdf' }),
    );

    expect(url.host).toBe('localhost:4566');
    expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
  });

  it('signs for the internal host when there is no public one', async () => {
    const single = createS3Storage({
      ...base,
      endpoint: 'http://storage:4566',
    });

    const url = new URL(
      await single.signedDownloadUrl({ key: 'workbooks/a/b/file.pdf' }),
    );

    expect(url.host).toBe('storage:4566');
  });

  it('signs differently for the two hosts, which is why one client cannot do both', async () => {
    /*
     * The measurement behind the design. If the host were not part of what
     * is signed, these two signatures would match and a string replace
     * would have been a perfectly good fix.
     */
    const internal = await createS3Storage({
      ...base,
      endpoint: 'http://storage:4566',
    }).signedDownloadUrl({
      key: 'workbooks/a/b/file.pdf',
      expiresInSeconds: 300,
    });

    const public_ = await createS3Storage({
      ...base,
      endpoint: 'http://storage:4566',
      publicEndpoint: 'http://localhost:4566',
    }).signedDownloadUrl({
      key: 'workbooks/a/b/file.pdf',
      expiresInSeconds: 300,
    });

    const sig = (url: string) =>
      new URL(url).searchParams.get('X-Amz-Signature');

    expect(sig(internal)).not.toBe(sig(public_));
  });
});
