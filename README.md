# Bookstore Kubernetes API

[![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

A cloud-native software engineering project that pairs a Flask REST API and browser catalog with MongoDB. The API runs in a Kubernetes Deployment. MongoDB runs in a StatefulSet backed by a 1 GiB PersistentVolumeClaim.

- [Deployment](docs/DEPLOYMENT.md)
- [Technical report and architecture](docs/TECHNICAL_REPORT.md)
- [API examples and testing](docs/TESTING.md)
- [Contributors](CONTRIBUTORS.md)

The web UI and API are available on port 8000 after port-forwarding. The included fictional catalog provides a reproducible starting record. Optional cover and summary endpoints query Open Library. The catalog REST endpoints use the local MongoDB service.
