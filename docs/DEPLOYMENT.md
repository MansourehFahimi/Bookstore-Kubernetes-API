# Local Kubernetes deployment

Enable Docker Desktop Kubernetes using kubeadm and confirm the `docker-desktop` context is ready. Run the scripts from the repository root. The API uses a Docker Desktop-local image and the MongoDB claim uses the cluster's default StorageClass.

On macOS or Bash:

```sh
export BOOKSTORE_MONGO_PASSWORD="$(openssl rand -hex 24)"
bash start.sh
```

On PowerShell:

```powershell
$env:BOOKSTORE_MONGO_PASSWORD = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
.\start.ps1
```

Keep the password for subsequent runs against the same claim. MongoDB initializes the account on an empty volume. Replacing the Kubernetes Secret alone does not rotate credentials in an existing database. Open http://localhost:8000 for the UI. Stop port-forwarding with Ctrl+C.

The application has no authentication layer. Keep access local through the port-forward. The MongoDB service is internal to the cluster.
