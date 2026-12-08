# Technical Report

Bookstore Kubernetes API is a cloud-native portfolio application derived from source snapshot `4bffe3f35921f0db51fdfaabb23dc28165817122`. The snapshot includes the redesigned UI and API introduced in `bc468a8`.

```mermaid
flowchart TD
    A["Local browser or curl"] --> B["Port-forward to API Service"]
    B --> C["Gunicorn and Flask API Deployment"]
    C --> D["MongoDB Service and StatefulSet"]
    D --> E["1 GiB PersistentVolumeClaim"]
    C --> F["Optional Open Library lookup"]
```

The browser uses same-origin HTTP and the Flask process serves its HTML, JavaScript and CSS. PyMongo accesses the books collection via the cluster's internal service. A unique ISBN index prevents duplicate records. The API validates JSON field types and uses PATCH for partial updates. Readiness uses the health endpoint, which pings MongoDB.

MongoDB stores its data directory on a dynamically provisioned claim. A Pod replacement should reuse the claim. Cluster storage provisioning and recovery should be verified with the procedure in [Testing](TESTING.md). The model is one application Deployment and one stateful data service.

The portfolio packaging replaces course datasets with fictional examples and reads MongoDB credentials from a Kubernetes Secret generated with a caller-provided password. The API is intended for a local demo.
