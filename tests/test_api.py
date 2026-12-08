import unittest
from pathlib import Path

import mongomock

from app import create_app
from seed_books import load_books


class BookstoreApiTests(unittest.TestCase):
    def setUp(self):
        self.client = create_app(mongomock.MongoClient().BOOKSTORE.books).test_client()
        self.book = {"isbn": "9780000000002", "title": "Test catalog entry", "price": 12.5}
        self.path = f"/books/{self.book['isbn']}"

    def test_health_and_frontend(self):
        self.assertEqual(self.client.get("/health").json, {"status": "ok"})
        for path in ("/", "/static/app.js", "/static/styles.css", "/static/midnight-library-hero.webp"):
            with self.client.get(path) as response:
                self.assertEqual(response.status_code, 200, path)

    def test_crud_and_duplicate(self):
        self.assertEqual(self.client.get(self.path).status_code, 404)
        created = self.client.post("/books", json=self.book)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.headers["Location"], self.path)
        self.assertEqual(self.client.post("/books", json=self.book).status_code, 409)
        self.assertEqual(self.client.get(self.path).json, self.book)
        self.assertEqual(self.client.get("/books").json, [self.book])
        self.assertEqual(self.client.patch(self.path, json={"price": 15}).status_code, 200)
        self.assertEqual(self.client.get(self.path).json["price"], 15)
        self.assertEqual(self.client.delete(self.path).status_code, 204)
        self.assertEqual(self.client.get(self.path).status_code, 404)

    def test_validation(self):
        self.assertEqual(self.client.post("/books", data="raw").status_code, 415)
        self.assertEqual(self.client.post("/books", json={"isbn": "invalid"}).status_code, 400)
        self.assertEqual(self.client.patch(self.path, json={"price": -1}).status_code, 400)

    def test_demo_seed_matches_api_schema(self):
        with (Path(__file__).resolve().parents[1] / "examples" / "books.json").open() as fixture:
            for record in load_books(fixture):
                self.assertEqual(self.client.post("/books", json=record).status_code, 201)
