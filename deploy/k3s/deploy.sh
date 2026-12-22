#!/bin/sh
set -eu
cd "$(dirname "$0")"
context=${1:?Usage: deploy.sh CONTEXT IMAGE:TAG [DOMAIN]}
image=${2:?Supply a tagged image available to the cluster}
host=${3:-}
case "$image" in
  *[!a-zA-Z0-9._:/@-]*|*:latest|*:) echo "Use a specific image tag or digest" >&2; exit 1 ;;
esac
case "${image##*/}" in
  *:*) ;;
  *) echo "Missing image tag or digest" >&2; exit 1 ;;
esac
case "$host" in
  *[!a-z0-9.-]*) echo "Expected a lowercase DNS name" >&2; exit 1 ;;
esac
k() { kubectl --context "$context" -n snapsandvision "$@"; }
k get secret portfolio-admin -o name
if [ -n "$host" ]; then
  k get secret portfolio-tls -o name
  k get ingressclass traefik -o name
fi
sed "s|IMAGE_REF|$image|" app.yaml | k apply -f -
k rollout status deployment/portfolio --timeout=180s
if [ -n "$host" ]; then
  sed "s/SITE_HOST/$host/g" ingress.yaml | k apply -f -
fi
