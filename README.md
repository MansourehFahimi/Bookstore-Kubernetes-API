# Bookstore Kubernetes API

[![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

An independent software engineering project for managing a book catalog through a Flask REST API and a browser-based interface. The application is containerized with Docker and deployed locally on Kubernetes, with MongoDB providing persistent catalog storage.

**Developed end-to-end by [Mansoureh Fahimi](https://github.com/MansourehFahimi).**

## Technology stack

| Layer | Technologies |
| --- | --- |
| Backend | Python, Flask, Gunicorn |
| Frontend | HTML, CSS, JavaScript |
| Database | MongoDB, PyMongo |
| Containerization | Docker |
| Orchestration | Kubernetes: Deployment, StatefulSet, Service, Namespace, Secret, PersistentVolumeClaim |

## System architecture

```mermaid
flowchart TD
    A["Browser or REST client"] --> B["Local port-forward"]
    subgraph K["Kubernetes cluster — bookstore namespace"]
        B --> C["API Service · port 8000"]
        C --> D["Flask + Gunicorn Deployment"]
        D --> E["Internal MongoDB Service"]
        E --> F["MongoDB StatefulSet"]
        F --> G["PersistentVolumeClaim · 1 GiB"]
        H["Kubernetes Secret"] -.-> D
        H -.-> F
    end
    D -.-> I["Open Library · optional lookup"]
    style K fill:transparent,stroke:#64748b,stroke-width:1px,stroke-dasharray:5 4
```

The browser interface and REST API are served by the same Flask application. The API communicates with MongoDB through its internal Kubernetes Service. A PersistentVolumeClaim provides storage for the database across Pod replacements; the verification procedure is documented in the testing guide.

## Key features

- Create, retrieve, update and delete book records through the REST API.
- Manage and browse the catalog through a web interface.
- Validate JSON fields and enforce unique ISBN records through a database index.
- Perform partial updates with HTTP PATCH.
- Retrieve optional book covers and summaries from Open Library.
- Store MongoDB credentials in a Kubernetes Secret generated from a caller-provided password.
- Check API and database connectivity through the health endpoint and Kubernetes readiness probes.

## API endpoints

The local base URL is `http://localhost:8000`.

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/` | Browser-based catalog |
| GET | `/health` | Application and database health |
| GET | `/books` | List books |
| GET | `/books/{isbn}` | Retrieve a book by ISBN |
| POST | `/books` | Create a book |
| PATCH | `/books/{isbn}` | Update selected book fields |
| DELETE | `/books/{isbn}` | Delete a book |
| GET | `/book-cover/{isbn}` | Optional Open Library cover lookup |
| GET | `/book-summary/{isbn}` | Optional Open Library summary lookup |

## Quick start

### Prerequisites

- Docker Desktop running with Kubernetes enabled (kubeadm).
- `kubectl` configured for the `docker-desktop` context.
- A default Kubernetes StorageClass.

Clone the repository:

```bash
git clone https://github.com/MansourehFahimi/Bookstore-Kubernetes-API.git
cd Bookstore-Kubernetes-API
```

### macOS / Bash

For a new database:

```bash
export BOOKSTORE_MONGO_PASSWORD="$(openssl rand -hex 24)"
bash start.sh
```

### Windows / PowerShell

For a new database:

```powershell
$env:BOOKSTORE_MONGO_PASSWORD = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
.\start.ps1
```

The startup scripts build the application image, configure Kubernetes resources, initialize the fictional sample catalog, check the services and start local port-forwarding.

Open **[http://localhost:8000](http://localhost:8000)** to access the catalog. Keep the same database password for subsequent runs against an existing claim. Stop port-forwarding with Ctrl+C.

See the [deployment guide](docs/DEPLOYMENT.md) for further details. The application is intended for local demonstration; it does not include an application authentication layer.

## Testing and verification

With the local port-forward active:

```bash
curl -fsS http://localhost:8000/health
curl -fsS http://localhost:8000/books
kubectl --context docker-desktop -n bookstore get pods,svc,pvc
```

The repository provides API testing examples for CRUD operations, a local Flask test suite, and a procedure for verifying MongoDB storage persistence after a StatefulSet restart.

```bash
python -m pip install -r requirements-dev.txt
python -m unittest discover -s tests -v
```

See [API examples and testing](docs/TESTING.md) for expected responses and detailed verification steps.

## Project ownership

This is an independent project developed by Mansoureh Fahimi, covering the REST API, web interface, database integration, Docker containerization, Kubernetes configuration, and technical documentation.

## Documentation

- [Deployment guide](docs/DEPLOYMENT.md)
- [Technical report and architecture](docs/TECHNICAL_REPORT.md)
- [API examples and testing](docs/TESTING.md)
- [Contributors](CONTRIBUTORS.md)

## License

[MIT](LICENSE)
