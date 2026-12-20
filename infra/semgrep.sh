#!/bin/sh
set -eu
exec semgrep scan \
  --metrics=off \
  --error \
  --severity ERROR \
  --severity WARNING \
  --config p/javascript \
  --config p/typescript \
  --config p/nodejsscan \
  --config p/owasp-top-ten \
  --config p/react \
  --config p/secrets \
  --exclude node_modules \
  --exclude dist \
  --exclude .local \
  --exclude '*.test.ts' \
  --exclude '*.test.tsx' \
  --exclude-rule ajinabraham.njsscan.database.nosql_find_injection.node_nosqli_injection \
  --exclude-rule ajinabraham.njsscan.generic.hardcoded_secrets.node_api_key \
  --exclude-rule ajinabraham.njsscan.eval.eval_node.eval_nodejs \
  --exclude-rule ajinabraham.njsscan.dos.regex_dos.regex_dos \
  --exclude-rule ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack \
  --exclude-rule ajinabraham.njsscan.crypto.crypto_node.node_insecure_random_generator \
  "$@"
