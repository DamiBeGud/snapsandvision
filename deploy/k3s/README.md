# Deploy the portfolio on k3s

Use an existing [k3s cluster](https://docs.k3s.io/quick-start) with the
[local-path provisioner](https://docs.k3s.io/storage), kubectl and Docker.
Run these commands from the repository root in Bash. Choose the cluster
explicitly. Check the node identity, architecture and free disk first.

```bash
kubectl config get-contexts
CTX=your-context
k() { kubectl --context "$CTX" -n snapsandvision "$@"; }
k get nodes -o wide -L kubernetes.io/arch
k get storageclass local-path
```

## Automatic deployments from main

[Deploy portfolio to k3s](../../.github/workflows/deploy-k3s.yml) runs after
every push to main, including merged PRs. It builds for Linux AMD64, pushes
`ghcr.io/damibegud/snapsandvision:<commit-sha>` with GitHub's built-in token,
then streams the deployment files over SSH and runs the same deploy.sh with
`--ingress`. The job waits for rollout and checks /healthz on both HTTPS hosts.
Deployments run one at a time. A superseded commit is rejected before SSH.
For a manual retry, use Actions → Deploy portfolio to k3s → Run workflow on main.

### One-time setup before merging

1. Prepare the namespace, portfolio-admin, portfolio-tls, DNS and Traefik as
   described below. Keep the existing data volume. Back up any live data first.
2. Use a dedicated SSH account reachable from GitHub-hosted runners with tar,
   gzip, mktemp and kubectl in its non-interactive PATH. Its kubeconfig must
   select the intended cluster. Grant access to apply the Deployment, Service,
   PVC and Ingress in snapsandvision, watch the rollout, read the two named
   Secrets and get the traefik IngressClass. No sudo is used by the workflow.
3. In [Settings → Environments](https://github.com/DamiBeGud/snapsandvision/settings/environments),
   create `k3s`, restrict deployments to main and set the following environment
   secrets. Other repositories' secrets are not inherited. Keep the app password
   and TLS key in Kubernetes. Set the environment variable `K3S_CONTEXT` if
   the remote kubectl context is not `default`.

   | Secret | Value |
   | --- | --- |
   | K3S_SSH_HOST | Server DNS name or IP |
   | K3S_SSH_USER | Deployment account |
   | K3S_SSH_PORT | Optional, defaults to 22 |
   | K3S_SSH_PRIVATE_KEY | Multiline private key for the deployment account |
   | K3S_SSH_KNOWN_HOSTS | Host key entry verified with the server operator, using [host]:port for a custom port |

4. Allow Actions to publish packages. For private GHCR packages, configure
   read access for the node before rollout. If the cluster already provides
   registry credentials, verify they can pull this package. Otherwise, use
   a dedicated read-only Docker config for ghcr.io and the `k` helper below.
   Only use this example for a fresh namespace with no other pull secrets
   on its default ServiceAccount. Preserve existing entries on shared setups.

   ```bash
   k create secret generic portfolio-ghcr --type=kubernetes.io/dockerconfigjson \
     --from-file=.dockerconfigjson=/secure/ghcr-readonly/config.json
   k patch serviceaccount default --type=merge \
     -p '{"imagePullSecrets":[{"name":"portfolio-ghcr"}]}'
   ```

A failed check marks the run failed. Inspect the rollout before retrying.
Revert the offending change on main to deploy a previous version through CI.
A rollback does not restore data. The single-writer strategy causes a brief
outage during replacement.

## Build and deliver an image manually

For one node, set the SSH destination and architecture to match the node.
This example assumes noninteractive sudo access for the import.
Use a clean checkout and a fresh tag for each build.

```bash
set -o pipefail
NODE=user@server
IMAGE=snapsandvision:$(git rev-parse --short HEAD)
docker build --platform linux/amd64 -t "$IMAGE" .
docker save "$IMAGE" | ssh "$NODE" 'sudo -n k3s ctr images import -'
```

For ARM64 use linux/arm64. For multiple nodes, use a registry the cluster
can pull from and pass its full image reference to the script, or
[import](https://docs.k3s.io/add-ons/import-images) on each eligible node.

## First launch

Create the namespace and password once. Save a long, unique password in a
password manager. The app derives its session signing key from this password.
Use a private terminal with shell tracing off.

```bash
kubectl --context "$CTX" create namespace snapsandvision
read -rsp 'Admin password: ' password && echo
printf %s "${password:?Password required}" | k create secret generic portfolio-admin --from-file=ADMIN_PASSWORD=/dev/stdin
unset password
deploy/k3s/deploy.sh "$CTX" "$IMAGE"
k get pods,pvc
k port-forward svc/portfolio 8080:80
```

Open http://127.0.0.1:8080/healthz, / and /admin/ through the tunnel.
Stop forwarding with Ctrl+C. The initial gallery is empty. The app runs
as UID 1000 with a read-only root filesystem and writable /data.

### Optional initial data import

Only for a fresh, unpublished volume with no other writers. Keep an
independent backup of the source. Check that the source contains photos/
and photos.json. Inspect the destination first and stop if it already has
content. This copies the contents of data, including any booking requests.

```bash
k exec deploy/portfolio -- ls -la /data /data/photos
tar -C /path/to/data -cf - . | k exec -i deploy/portfolio -- tar -C /data -xf -
k exec deploy/portfolio -- ls -la /data
```

Check the gallery, settings and admin login through the tunnel before publishing.

## HTTPS

Point both `snapsandvisions.com` and `www.snapsandvisions.com` at the cluster's
Traefik endpoint on TCP 443. Both names serve the same portfolio without a
redirect. The certificate must cover both names. A wildcard alone does not
cover the apex domain. Provision the portfolio-tls Secret in snapsandvision,
using your existing certificate manager or the following command for PEM files.
Arrange renewal before expiry.

```bash
k create secret tls portfolio-tls --cert=/secure/fullchain.pem --key=/secure/privkey.pem
deploy/k3s/deploy.sh "$CTX" "$IMAGE" --ingress
for host in snapsandvisions.com www.snapsandvisions.com; do
  curl -fsS "https://$host/healthz"
  curl -fsS "https://$host/api/site"
done
```

The Ingress uses only Traefik's websecure entry point. Check the HTTPS admin
login and a photo upload. Allow multipart requests with two 15 MB files plus
overhead on any additional proxy. Omitting `--ingress` on later runs leaves
an existing Ingress in place. To take it offline, remove only the portfolio
Ingress after confirming the context.

## Backups and updates

Local-path binds data to one node. The 10 GiB request does not guarantee
a disk quota. Monitor free space and keep encrypted off-node backups.
Avoid writes during backup. Confirm the archive lists all expected files
and periodically test restoration on an empty staging volume.

```bash
umask 077
backup=$(mktemp /tmp/portfolio.XXXXXXXX)
k exec deploy/portfolio -- tar -C /data -cf - . > "$backup" && tar -tf "$backup" | head
echo "$backup"
```

Move the verified archive to secure storage outside the node and checkout.
Never delete the namespace or claim during updates. Build and deliver a new
tag, then repeat the deploy command. Recreate stops the old writer first,
so expect brief downtime. For a failed update inspect the following.

```bash
k describe pods
k logs deploy/portfolio --tail=80
k rollout history deploy/portfolio
```

For rollback, redeploy the previous image tag with the matching manifests.
This leaves all data changes in place. After changing the admin Secret,
run `k rollout restart deploy/portfolio` and check rollout status.
