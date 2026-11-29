#!/usr/bin/env bash
# Builds the image (tests included), imports it into k3s and restarts the app.
# The manifests live in ~/k3s-projects/services/geometric-defense.
set -eo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
MANIFESTS=/home/michael/k3s-projects/services/geometric-defense
export KUBECONFIG="${KUBECONFIG:-/home/michael/.kube/config}"

echo "[+] Building geometric-defense:latest (runs the tests)..."
docker build -t geometric-defense:latest "$REPO"

echo "[+] Importing into the k3s image store..."
docker save geometric-defense:latest | sudo -n /usr/local/sbin/k3s-import-image geometric-defense

echo "[+] Applying manifests..."
kubectl apply -k "$MANIFESTS"
# Fixed tag + imagePullPolicy Never: restart to pick the new image up (when the app is on).
kubectl -n geometric-defense-ns rollout restart deployment/geometric-defense
kubectl -n geometric-defense-ns rollout status deployment/geometric-defense --timeout=120s || true

docker image prune -f >/dev/null
echo "[+] Done: http://my-ai-realm:20000"
