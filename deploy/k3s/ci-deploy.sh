#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

: "${K3S_SSH_HOST:?Set K3S_SSH_HOST in the k3s environment}"
: "${K3S_SSH_USER:?Missing K3S_SSH_USER}"
: "${K3S_SSH_PRIVATE_KEY:?Missing K3S_SSH_PRIVATE_KEY}"
: "${K3S_SSH_KNOWN_HOSTS:?Missing K3S_SSH_KNOWN_HOSTS}"
# Only these two values are interpolated into the remote shell command.
[[ $K3S_CONTEXT =~ ^[a-zA-Z0-9._:@/-]+$ && $IMAGE =~ ^ghcr.io/[a-z0-9._/-]+:[a-f0-9]{40}$ ]] || {
  echo "Invalid context or image" >&2
  exit 1
}

umask 077
dir=$(mktemp -d)
trap 'rm -f "$dir/key" "$dir/known_hosts"; rmdir "$dir"' EXIT
printf '%s\n' "$K3S_SSH_PRIVATE_KEY" > "$dir/key"
printf '%s\n' "$K3S_SSH_KNOWN_HOSTS" > "$dir/known_hosts"
unset K3S_SSH_PRIVATE_KEY K3S_SSH_KNOWN_HOSTS

remote=(ssh -T -p "${K3S_SSH_PORT:-22}" \
  -i "$dir/key" -o BatchMode=yes -o IdentitiesOnly=yes -o ConnectTimeout=15 \
  -o StrictHostKeyChecking=yes -o "UserKnownHostsFile=$dir/known_hosts" \
  -l "$K3S_SSH_USER" -- "$K3S_SSH_HOST")
docker save "$IMAGE" | gzip -1 | "${remote[@]}" '
    set -eo pipefail
    test "$(hostname)" = homeserver1
    gzip -dc | sudo -n /usr/local/bin/k3s ctr -n k8s.io images import -
  '
tar -czf - deploy.sh app.yaml ingress.yaml | "${remote[@]}" "
    test \"\$(hostname)\" = homeserver1 || exit 1
    set -eu
    dir=\$(mktemp -d)
    trap 'rm -f \"\$dir/deploy.sh\" \"\$dir/app.yaml\" \"\$dir/ingress.yaml\"; rmdir \"\$dir\"' EXIT
    tar -xzf - -C \"\$dir\"
    sh \"\$dir/deploy.sh\" '$K3S_CONTEXT' '$IMAGE' --ingress
    kubectl --context '$K3S_CONTEXT' -n snapsandvision wait --for=create certificate/portfolio-tls --timeout=60s
    kubectl --context '$K3S_CONTEXT' -n snapsandvision wait --for=condition=Ready certificate/portfolio-tls --timeout=240s
  "

for host in snapsandvisions.com www.snapsandvisions.com; do
  curl -fsS --max-time 10 --retry 5 --retry-delay 4 --retry-all-errors \
    "https://$host/healthz" | grep -qx OK
  echo "$host is healthy"
done
