# API examples and testing

With the local port-forward active:

```sh
base=http://localhost:8000
curl -fsS "$base/health"
curl -fsS "$base/books"
curl -fsS "$base/books/9780000000001"
curl -fsS -X POST "$base/books" -H 'Content-Type: application/json' -d '{"isbn":"9780000000002","title":"Temporary demo","price":12.5}'
curl -fsS -X PATCH "$base/books/9780000000002" -H 'Content-Type: application/json' -d '{"price":15}'
curl -fsS "$base/books/9780000000002"
curl -fsS -X DELETE "$base/books/9780000000002"
```

Expected mutation responses are 201, 200 and 204. Check that the follow-up GET returns 404 after deletion. Load `/` and verify that the UI loads the sample book and reflects API mutations.

To check persistence on a disposable development cluster, create a new test book, restart the MongoDB StatefulSet, wait for rollout and repeat GET. The test book should still exist. Inspect the bound claim with `kubectl --context docker-desktop -n bookstore get pvc`. The Flask test suite uses an in-memory MongoDB test double and does not measure disk persistence.

Run the local test suite with `python -m pip install -r requirements-dev.txt` followed by `python -m unittest discover -s tests -v`.
