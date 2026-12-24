#!/usr/bin/env bash
# Picks the UI test suite for the changed files, read from stdin, one per line.
# Prints "suite=" and "areas=" lines for GITHUB_OUTPUT. The areas are tags in biplav00/fernhill-ui-tests.
# Docs and unit tests need no UI tests. A file that is not listed runs every test, so new or shared code is never missed.
set -euo pipefail

suite=none
areas=
while IFS= read -r file; do
  case $file in
    *.md | *.test.ts | .gitignore) continue ;;
    server/routes/auth.ts | server/routes/oauth.ts | web/pages/account.tsx) areas+='auth account ' ;;
    server/routes/products.ts | web/pages/shop.tsx | web/pages/home.tsx | web/components/search.tsx) areas+='shop ' ;;
    server/routes/orders.ts | server/services/orders.ts | server/payments.ts | web/pages/orders.tsx) areas+='checkout orders ' ;;
    server/domain/pricing.ts | server/domain/slots.ts | server/domain/order-status.ts) areas+='checkout orders ' ;;
    server/services/returns.ts | server/domain/returns.ts) areas+='orders admin ' ;;
    server/routes/admin.ts | web/pages/admin.tsx | web/pages/staff.tsx) areas+='admin ' ;;
    *) suite=full; areas=; break ;;
  esac
  suite=sanity
done

echo "suite=$suite"
echo "areas=$(tr ' ' '\n' <<< "$areas" | sed '/^$/d' | sort -u | paste -sd, -)"
