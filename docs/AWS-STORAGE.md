# The real S3 bucket

Workbook files live in object storage. Locally that is LocalStack, a
fake S3 running in Docker. This is how to make the real one, and how
to know it works rather than assume it.

Do this before moving the app to Lightsail. A deployment can succeed
completely while buyers still cannot download anything they paid for,
because the application and the bucket fail independently.

## What the app actually does to the bucket

Three operations, and no others:

| Operation    | Used for                                   |
| ------------ | ------------------------------------------ |
| `PutObject`  | publishing a workbook file                 |
| `GetObject`  | reading a file, and signing download links |
| `HeadObject` | asking whether a file is there             |

It never lists the bucket, and **it never deletes anything**. The
policy below grants nothing more than that, so a leaked key cannot
destroy the shop's inventory.

## 1. Make the bucket

In the S3 console, create a bucket. Two settings matter:

- **Block all public access: ON.** These are paid products. A public
  bucket means anyone who learns a key takes the file, and nothing in
  the application ever sees it happen.
- **Region**: pick one and remember it. It has to match `S3_REGION`
  exactly, or signatures are generated that S3 will not honour.

Nothing else needs changing. No CORS rules: downloads work by
redirecting the browser to a signed link, which is an ordinary
navigation, and CORS does not apply to those.

## 2. The policy

Create a policy with this, replacing `YOUR-BUCKET`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadAndWriteObjects",
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject"],
      "Resource": "arn:aws:s3:::YOUR-BUCKET/*"
    },
    {
      "Sid": "AskWhetherAKeyExists",
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::YOUR-BUCKET"
    }
  ]
}
```

### Why `s3:ListBucket` is there when the app never lists

This is the part that is easy to get wrong, and it fails in a way
that points at the wrong thing.

Asking S3 about a file that does not exist normally answers **404 Not
Found**. But if the caller is not allowed to list the bucket, S3
answers **403 Forbidden** instead — deliberately, so that an outsider
cannot map which keys exist by watching which error comes back.

The application treats 403 as "our credentials are wrong" and throws,
which is correct: a missing file and a broken bucket must not look
alike. Without `s3:ListBucket`, **every missing file is reported as a
broken bucket**, and you go looking at your keys when the keys are
fine.

LocalStack does not reproduce this, so nothing you run locally will
ever show it to you.

## 3. The user and its keys

Create an IAM **user** (not a role) for the application, attach the
policy above, and create an access key for it.

Keep this user to this one job. It should not be the account you log
in with, and it should not carry permissions for anything else: the
blast radius of these keys leaking should be "someone can read and
write workbook files", not "someone owns the account".

## 4. Point the app at it

Four variables. Locally, in `.env.local`; later, in the Lightsail
container service's environment:

```
S3_BUCKET=your-bucket-name
S3_REGION=the-region-you-chose
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
```

Leave `S3_ENDPOINT` **unset** for real AWS. It exists only to point
the app at LocalStack; setting it also switches the SDK to an older
URL style that AWS has deprecated.

## 5. Prove it works

```
pnpm storage:check
```

This talks to the real bucket using exactly the code path production
uses, and checks six things:

1. a file can be uploaded
2. it can be seen afterwards
3. **a missing file is reported as missing** — the `s3:ListBucket`
   trap above
4. the bytes read back are the bytes sent
5. a download link can be signed, and fetching it works
6. **an unsigned request is refused** — if this fails, the bucket is
   public and every workbook in it is free to anyone

It refuses to fall back to LocalStack if a variable is missing. A
check that quietly passed against the fake bucket would be worse than
no check.

It leaves one small file behind, under `zz-storage-check/`. The
application has no delete permission by design, so it cannot tidy up
after itself. Remove it from the console if it bothers you.

## 6. The part that is easy to forget

**The new bucket is empty.** The database still holds rows saying
where each workbook's file lives, and those keys now point at
nothing.

So after the bucket is working, check whether any published version
refers to a file that is not there:

```sql
select p.slug, v.version_label, v.storage_key
from product_versions v
join products p on p.id = v.product_id
where v.is_current;
```

Every key in that list has to exist in the new bucket. Re-publish
them with `pnpm workbook:publish` against the real storage, or the
shop will sell files it cannot deliver — the same failure the admin
panel warns about in red, arriving by a different route.
