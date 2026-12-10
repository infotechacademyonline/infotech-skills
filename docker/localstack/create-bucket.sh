#!/bin/sh
# create-bucket.sh
# Creates the private workbook bucket once LocalStack is ready.
# Called by: LocalStack itself, from /etc/localstack/init/ready.d.
#
# Why a hook rather than a second container: a one-shot companion service
# exits as soon as it succeeds, and `docker compose up --wait` counts an
# exited container as a failed one - so every `pnpm services:up` ended in
# "container isk-storage-init exited (0)" and a non-zero exit code. A
# healthy stack that reports failure trains people to ignore the output.
#
# In AWS this is Terraform's job. Nothing here runs in production.
set -eu

BUCKET="${ISK_BUCKET:-isk-workbooks}"

# Idempotent: a second `up` finds the bucket already there, which is success.
if awslocal s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  echo "bucket $BUCKET already exists"
else
  awslocal s3 mb "s3://$BUCKET"
  echo "bucket $BUCKET created"
fi

# No public-read policy is applied anywhere, deliberately. Every byte leaves
# through a signed URL that an entitlement check decided to mint.
echo "bucket $BUCKET ready, private"
