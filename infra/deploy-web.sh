#!/usr/bin/env bash
# Build the React app and publish it to the stack's S3 bucket + CloudFront.
#   infra/deploy-web.sh [stack-name]   (default linkvault-prod)
set -euo pipefail
STACK="${1:-linkvault-prod}"
cd "$(dirname "$0")/.."
out() { aws cloudformation describe-stacks --stack-name "$STACK" \
          --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
BUCKET="$(out WebBucketName)"
if [ -z "$BUCKET" ] || [ "$BUCKET" = "None" ]; then
  echo "This stack has no web bucket (deployed with UseCloudFront=false). Run the web app locally instead:"
  echo "  cd apps/web && LINKVAULT_API=$(out ApiUrl) npm run dev"
  exit 1
fi
DIST="$(out DistributionId)"
(cd apps/web && npm ci && npm run build)
# Hashed assets cache forever; everything else (index.html, manifest, sw.js) must revalidate.
aws s3 sync apps/web/dist/assets "s3://$BUCKET/assets" --delete --cache-control "public,max-age=31536000,immutable"
aws s3 sync apps/web/dist "s3://$BUCKET" --delete --exclude "assets/*" --cache-control "no-cache"
aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/index.html" "/" "/manifest.webmanifest" "/sw.js" >/dev/null
echo "Web app published: $(out AppUrl)"
