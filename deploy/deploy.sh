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

# The OpenAI key for the generated remarks: copied from the local key file into a
# cluster Secret (never committed). Without it the game uses canned lines.
KEY_FILE="${OPENAI_KEY_FILE:-$HOME/.config/mimamo/openai_api_key}"
if [ -r "$KEY_FILE" ]; then
  kubectl -n geometric-defense-ns create secret generic geometric-defense-openai \
    --from-file=OPENAI_API_KEY="$KEY_FILE" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
  echo "[+] OpenAI key secret updated."
fi
# Fixed tag + imagePullPolicy Never: restart to pick the new image up (when the app is on).
kubectl -n geometric-defense-ns rollout restart deployment/geometric-defense
kubectl -n geometric-defense-ns rollout status deployment/geometric-defense --timeout=120s || true

docker image prune -f >/dev/null
echo "[+] Done: http://my-ai-realm:20000"
