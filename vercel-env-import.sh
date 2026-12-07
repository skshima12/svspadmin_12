#!/bin/sh
# .env ke saare filled values Vercel me daal deta hai (pehle: npm i -g vercel && vercel link)
grep -v '^#' .env | grep '=.' | while IFS='=' read -r k v; do
  for e in production preview; do printf '%s' "$v" | vercel env add "$k" "$e" --force >/dev/null && echo "set $k ($e)"; done
done
