import 'server-only';

/**
 * s3.adapter.ts
 * The storage port, spoken to anything that implements the S3 API.
 * Called by: src/features/storage/server.ts, and the integration tests.
 *
 * One adapter for both environments on purpose. Development talks to
 * LocalStack and production will talk to real S3, over the same SDK and the
 * same signing code - so the code path that matters is the one exercised
 * every day rather than one that first runs in production.
 *
 * The alternative, a filesystem adapter for development, was considered and
 * rejected for that reason: it would mean signing, expiry and content
 * disposition are precisely the things no local test ever touches.
 */
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isSafeStorageKey } from '../keys';
import {
  SIGNED_URL_DEFAULT_SECONDS,
  SIGNED_URL_MAX_SECONDS,
  type SignedDownloadRequest,
  StorageError,
  type StoragePort,
} from './storage.port';

export interface S3AdapterConfig {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /**
   * Set for LocalStack, left unset for real S3 (where the SDK works the
   * endpoint out from the region).
   */
  endpoint?: string | undefined;
  /**
   * The endpoint to put in a SIGNED URL, when that differs from the one we
   * talk to ourselves.
   *
   * Unset in production, where they are the same public hostname, and the
   * reason it has to exist at all is Docker. Inside the compose network the
   * application reaches the bucket at `http://storage:4566`, because
   * `storage` is the service name - while the customer's browser, which is
   * the thing that follows the signed URL, is outside that network and must
   * use `http://localhost:4566`. A single endpoint cannot be both.
   *
   * It cannot be fixed by string-replacing the host afterwards either: a
   * SigV4 signature covers the Host header, so changing the host of a
   * signed URL invalidates it. The URL has to be SIGNED for the host the
   * client will use, which means a second client.
   */
  publicEndpoint?: string | undefined;
}

export function createS3Storage(config: S3AdapterConfig): StoragePort {
  function clientFor(endpoint: string | undefined): S3Client {
    return new S3Client({
      region: config.region,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      ...(endpoint
        ? {
            endpoint,
            /*
             * Path-style addressing (`endpoint/bucket/key`) rather than
             * virtual-hosted (`bucket.endpoint/key`). Required against a
             * local endpoint, because `isk-workbooks.localhost` is not a
             * name that resolves. Real S3 prefers virtual-hosted, which is
             * why this is tied to having an endpoint rather than set
             * always.
             */
            forcePathStyle: true,
          }
        : {}),
    });
  }

  /* The client we talk to: put, head, everything server-side. */
  const client = clientFor(config.endpoint);

  /*
   * The client we SIGN with. The same one unless a public endpoint is set,
   * so production and development both sign with exactly the client they
   * use - and only a split-horizon setup like compose pays for a second.
   */
  const signer = config.publicEndpoint
    ? clientFor(config.publicEndpoint)
    : client;

  /** Reject a bad key here, once, rather than in each method. */
  function checked(key: string): string {
    if (!isSafeStorageKey(key)) {
      throw new StorageError(
        'ISK-STO-400',
        'That object key is not one this store will use.',
      );
    }
    return key;
  }

  return {
    async signedDownloadUrl(request: SignedDownloadRequest): Promise<string> {
      const key = checked(request.key);

      /*
       * Clamped, not validated. A caller asking for a day gets fifteen
       * minutes rather than an exception, because the failure mode of
       * throwing here is a customer seeing an error page over a number they
       * never chose - while the failure mode of clamping is a link that
       * expires sooner than some code hoped. One of those is a bug report
       * and the other is a support ticket from a paying customer.
       */
      const requested = request.expiresInSeconds ?? SIGNED_URL_DEFAULT_SECONDS;
      const expiresIn = Math.max(
        1,
        Math.min(Math.floor(requested), SIGNED_URL_MAX_SECONDS),
      );

      const command = new GetObjectCommand({
        Bucket: config.bucket,
        Key: key,
        /*
         * `attachment` makes the browser save the file instead of trying to
         * display it, which for a PDF also means it is never rendered in a
         * tab on our origin. The filename is already sanitised by the
         * caller; this is the header it lands in.
         *
         * Note these are RESPONSE overrides carried in the signed query
         * string, so they are covered by the signature - a recipient cannot
         * edit the filename without invalidating the URL.
         */
        ...(request.filename
          ? {
              ResponseContentDisposition: `attachment; filename="${request.filename}"`,
            }
          : {}),
      });

      return getSignedUrl(signer, command, { expiresIn });
    },

    async put(input): Promise<void> {
      await client.send(
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: checked(input.key),
          Body: input.body,
          ContentType: input.contentType,
        }),
      );
    },

    async get(key: string): Promise<Uint8Array> {
      try {
        const answer = await client.send(
          new GetObjectCommand({ Bucket: config.bucket, Key: checked(key) }),
        );

        if (!answer.Body) {
          throw new StorageError(
            'ISK-STO-502',
            `The bucket returned no body for ${key}.`,
          );
        }

        /*
         * `transformToByteArray` rather than reading the stream by hand:
         * the SDK offers the same method whichever runtime it finds
         * itself in, so this does not have to know.
         */
        return await answer.Body.transformToByteArray();
      } catch (error) {
        if (error instanceof StorageError) throw error;

        const status = (error as { $metadata?: { httpStatusCode?: number } })
          .$metadata?.httpStatusCode;

        /*
         * The same distinction `exists` draws below, for the same reason:
         * a missing object is a content problem and a 403 is an outage.
         * Both are errors here - unlike `exists` there is no sensible
         * value to return - but the codes differ so the logs can tell
         * them apart.
         */
        throw new StorageError(
          status === 404 ? 'ISK-STO-404' : 'ISK-STO-502',
          `The object ${key} could not be read (status ${String(status)}).`,
        );
      }
    },

    async exists(key: string): Promise<boolean> {
      try {
        await client.send(
          new HeadObjectCommand({ Bucket: config.bucket, Key: checked(key) }),
        );
        return true;
      } catch (error) {
        /*
         * A missing object and a broken bucket must not look alike. S3
         * answers 404 for the first and 403 for a credential problem, and
         * returning false for both would turn "our keys are wrong" into
         * "every workbook is missing" - a silent, total outage reported as
         * a content problem.
         */
        const status = (error as { $metadata?: { httpStatusCode?: number } })
          .$metadata?.httpStatusCode;

        if (status === 404) return false;

        throw new StorageError(
          'ISK-STO-502',
          `The bucket could not be asked about an object (status ${String(status)}).`,
        );
      }
    },
  };
}
