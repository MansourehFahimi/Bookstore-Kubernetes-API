#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "$0")"

: "${BOOKSTORE_MONGO_PASSWORD:?Set BOOKSTORE_MONGO_PASSWORD to your local MongoDB password}"
if [[ ! "$BOOKSTORE_MONGO_PASSWORD" =~ ^[A-Za-z0-9_-]{24,}$ ]]; then
    echo "Use at least 24 URI-safe characters (A-Z, a-z, 0-9, _ or -)." >&2
    exit 1
fi

# Step 1: Check Docker and Kubernetes

echo "[1/8] Checking Docker and Kubernetes..."

docker info --format "{{.ServerVersion}}"

kubectl --context docker-desktop wait \
    --for=condition=Ready nodes --all --timeout=120s


# Step 2: Build Docker image

echo "[2/8] Building Docker image..."

docker build -t bookstore-api:1.0.0 .


# Step 3: Create namespace and credentials

echo "[3/8] Creating namespace and credentials..."

kubectl --context docker-desktop apply -f k8s/namespace.yaml

kubectl --context docker-desktop -n bookstore \
    create secret generic mongodb-credentials \
    --from-literal=MONGO_INITDB_ROOT_USERNAME=admin \
    --from-literal=MONGO_INITDB_ROOT_PASSWORD="$BOOKSTORE_MONGO_PASSWORD" \
    --dry-run=client -o yaml | \
    kubectl --context docker-desktop apply -f -


# Step 4: Deploy MongoDB

echo "[4/8] Starting MongoDB..."

kubectl --context docker-desktop apply -f k8s/mongodb.yaml

kubectl --context docker-desktop -n bookstore \
    rollout status statefulset/mongodb --timeout=300s


# Step 5: Deploy Flask application

echo "[5/8] Starting Bookstore application..."

kubectl --context docker-desktop apply -f k8s/api.yaml

kubectl --context docker-desktop -n bookstore \
    rollout restart deployment/bookstore-api

kubectl --context docker-desktop -n bookstore \
    rollout status deployment/bookstore-api --timeout=180s


# Step 6: Load fictional demo catalog

echo "[6/8] Loading demo catalog..."

kubectl --context docker-desktop -n bookstore \
    exec -i deployment/bookstore-api -- \
    python seed_books.py < examples/books.json


# Step 7: Verify application and database

echo "[7/8] Verifying application..."

kubectl --context docker-desktop -n bookstore \
    exec deployment/bookstore-api -- python check_mongodb.py

kubectl --context docker-desktop -n bookstore get pods

kubectl --context docker-desktop -n bookstore get services

kubectl --context docker-desktop -n bookstore get pvc


# Step 8: Start port forwarding

echo "[8/8] Starting local access..."

echo ""
echo "========================================"
echo "  BOOKSTORE - DEPLOYMENT SUCCESSFUL"
echo "========================================"
echo ""
echo "Application: http://localhost:8000"
echo "Health API:  http://localhost:8000/health"
echo "Books API:   http://localhost:8000/books"
echo ""
echo "Keep this terminal open."
echo "Press Ctrl+C to stop port forwarding."
echo ""

kubectl --context docker-desktop -n bookstore \
    port-forward svc/bookstore-api 8000:8000
