#!/bin/sh
set -eu
cd "$(dirname "$0")"
context=${1:?Usage: deploy.sh CONTEXT IMAGE:TAG [--ingress]}
image=${2:?Supply a tagged image available to the cluster}
publish=${3:-}
case "$image" in
  *[!a-zA-Z0-9._:/@-]*|*:latest|*:) echo "Use a specific image tag or digest" >&2; exit 1 ;;
esac
case "${image##*/}" in
  *:*) ;;
  *) echo "Missing image tag or digest" >&2; exit 1 ;;
esac
case "$publish" in
  ""|--ingress|snapsandvisions.com) ;;
  *) echo "Use --ingress to publish snapsandvisions.com and www.snapsandvisions.com" >&2; exit 1 ;;
esac
k() { kubectl --context "$context" -n snapsandvision "$@"; }
k get secret portfolio-admin -o name
if [ -n "$publish" ]; then
  k get ingressclass nginx -o name
  k get clusterissuer letsencrypt-production -o name
fi
sed "s|IMAGE_REF|$image|" app.yaml | k apply -f -
k rollout status deployment/portfolio --timeout=180s
if [ -n "$publish" ]; then
  k apply -f ingress.yaml
fi
