"""Load the course's BOOKSTORE JSON array from standard input."""

import json
import os
import sys

from pymongo import MongoClient

from app import BOOK_FIELDS, validate_book

SWAPPED_FIELDS = {
    ("Mastering JavaScript Design Patterns", "1783987987"),
    ("CSS3: The Missing Manual", "1449325947"),
}


def load_books(source):
    records = json.load(source)
    if not isinstance(records, list) or not records:
        raise ValueError("Expected a non-empty JSON array of books.")

    books = []
    seen = set()
    for number, record in enumerate(records, start=1):
        if not isinstance(record, dict) or record.keys() not in (BOOK_FIELDS,BOOK_FIELDS - {"description"}):
            raise ValueError(f"Record {number} does not match the course schema.")
        book = record.copy()
        if (book["isbn"], book["title"]) in SWAPPED_FIELDS:
            book["isbn"], book["title"] = book["title"], book["isbn"]
        validate_book(book)
        isbn = book["isbn"]
        if isbn in seen:
            raise ValueError(f"Duplicate ISBN in the source: {isbn}.")
        seen.add(isbn)
        books.append(book)
    return books


def seed_books(collection, books):
    collection.create_index("isbn", unique=True)
    inserted = 0
    for book in books:
        result = collection.update_one(
            {"isbn": book["isbn"]}, {"$setOnInsert": book}, upsert=True
        )
        inserted += result.upserted_id is not None
    return inserted


def main():
    books = load_books(sys.stdin)
    uri = os.environ.get("MONGODB_URI")
    if not uri:
        raise SystemExit("Set MONGODB_URI before importing books.")
    with MongoClient(uri, serverSelectionTimeoutMS=5000) as client:
        inserted = seed_books(client["BOOKSTORE"]["books"], books)
    print(f"Source records: {len(books)}. Inserted: {inserted}. Already present: {len(books) - inserted}.")


if __name__ == "__main__":
    main()
