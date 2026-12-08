$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if ($env:BOOKSTORE_MONGO_PASSWORD -cnotmatch '\A[A-Za-z0-9_-]{24,}\z') {
    throw "Set BOOKSTORE_MONGO_PASSWORD to at least 24 URI-safe characters (A-Z, a-z, 0-9, _ or -)."
}

# Step 1: Check Docker and Kubernetes

Write-Host "[1/8] Checking Docker and Kubernetes..." -ForegroundColor Cyan

docker info --format "{{.ServerVersion}}"

if ($LASTEXITCODE -ne 0) {
    throw "Please start Docker Desktop."
}

kubectl --context docker-desktop wait --for=condition=Ready nodes --all --timeout=120s

if ($LASTEXITCODE -ne 0) {
    throw "Kubernetes is not ready."
}


# Step 2: Build Docker image

Write-Host "[2/8] Building Docker image..." -ForegroundColor Cyan

docker build -t bookstore-api:1.0.0 .

if ($LASTEXITCODE -ne 0) {
    throw "Docker build failed."
}


# Step 3: Create namespace and credentials

Write-Host "[3/8] Creating namespace and credentials..." -ForegroundColor Cyan

kubectl --context docker-desktop apply -f k8s/namespace.yaml

if ($LASTEXITCODE -ne 0) {
    throw "Namespace creation failed."
}

$secret = kubectl --context docker-desktop -n bookstore create secret generic mongodb-credentials --from-literal=MONGO_INITDB_ROOT_USERNAME=admin "--from-literal=MONGO_INITDB_ROOT_PASSWORD=$env:BOOKSTORE_MONGO_PASSWORD" --dry-run=client -o yaml

if ($LASTEXITCODE -ne 0) {
    throw "Secret generation failed."
}

$secret | kubectl --context docker-desktop apply -f -

if ($LASTEXITCODE -ne 0) {
    throw "Secret deployment failed."
}


# Step 4: Deploy MongoDB

Write-Host "[4/8] Starting MongoDB..." -ForegroundColor Cyan

kubectl --context docker-desktop apply -f k8s/mongodb.yaml

if ($LASTEXITCODE -ne 0) {
    throw "MongoDB deployment failed."
}

kubectl --context docker-desktop -n bookstore rollout status statefulset/mongodb --timeout=300s

if ($LASTEXITCODE -ne 0) {
    throw "MongoDB is not ready."
}


# Step 5: Deploy Flask application

Write-Host "[5/8] Starting Bookstore application..." -ForegroundColor Cyan

kubectl --context docker-desktop apply -f k8s/api.yaml

if ($LASTEXITCODE -ne 0) {
    throw "Application deployment failed."
}

kubectl --context docker-desktop -n bookstore rollout restart deployment/bookstore-api

if ($LASTEXITCODE -ne 0) {
    throw "Application restart failed."
}

kubectl --context docker-desktop -n bookstore rollout status deployment/bookstore-api --timeout=180s

if ($LASTEXITCODE -ne 0) {
    throw "Application is not ready."
}


# Step 6: Load fictional demo catalog

Write-Host "[6/8] Loading demo catalog..." -ForegroundColor Cyan
cmd /c "kubectl --context docker-desktop -n bookstore exec -i deployment/bookstore-api -- python seed_books.py < examples/books.json"
if ($LASTEXITCODE -ne 0) {
    throw "Demo catalog import failed."
}

# Step 7: Verify application and database

Write-Host "[7/8] Verifying application..." -ForegroundColor Cyan

kubectl --context docker-desktop -n bookstore exec deployment/bookstore-api -- python check_mongodb.py

if ($LASTEXITCODE -ne 0) {
    throw "MongoDB verification failed."
}

kubectl --context docker-desktop -n bookstore get pods

if ($LASTEXITCODE -ne 0) {
    throw "Pod verification failed."
}

kubectl --context docker-desktop -n bookstore get services

if ($LASTEXITCODE -ne 0) {
    throw "Service verification failed."
}

kubectl --context docker-desktop -n bookstore get pvc

if ($LASTEXITCODE -ne 0) {
    throw "Storage verification failed."
}


# Step 8: Start port forwarding

Write-Host "[8/8] Starting local access..." -ForegroundColor Cyan

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  BOOKSTORE - DEPLOYMENT SUCCESSFUL" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""
Write-Host "Application: http://localhost:8000"
Write-Host "Health API:  http://localhost:8000/health"
Write-Host "Books API:   http://localhost:8000/books"
Write-Host ""
Write-Host "Keep this terminal open."
Write-Host "Press Ctrl+C to stop port forwarding."
Write-Host ""

kubectl --context docker-desktop -n bookstore port-forward svc/bookstore-api 8000:8000

if ($LASTEXITCODE -ne 0) {
    throw "Port forwarding failed."
}
