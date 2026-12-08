"""REST API for the AIN-3003 BOOKSTORE project."""

import math
import os
import re
import json
import unicodedata
from difflib import SequenceMatcher
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

from flask import Flask, jsonify, render_template, request, url_for
from pymongo import MongoClient, ReturnDocument
from pymongo.errors import ConnectionFailure, DuplicateKeyError, OperationFailure

TEXT_FIELDS = {"isbn", "title", "category", "coverPhoto", "description"}
INTEGER_FIELDS = {"year", "page"}
NESTED_FIELDS = {
    "author": {"identityNo": str, "firstName": str, "lastName": str},
    "publisher": {"id": int, "name": str},
}
BOOK_FIELDS = TEXT_FIELDS | INTEGER_FIELDS | NESTED_FIELDS.keys() | {"price"}
ISBN_PATTERN = re.compile(r"(?:[0-9]{9}[0-9Xx]|[0-9]{13})")
OPEN_LIBRARY_BASE = "https://openlibrary.org"
OPEN_LIBRARY_USER_AGENT = "MansourehDigitalLibrary/0.9 (AIN3003 educational project)"


def has_isbn_format(value):
    """Check the digit format while preserving the course data's hyphens."""
    return isinstance(value, str) and bool(ISBN_PATTERN.fullmatch(value.replace("-", "")))


def validate_value(field, value, expected_type):
    if expected_type is str and isinstance(value, str) and value.strip():
        return value.strip()
    if expected_type is int and type(value) is int and 0 < value <= 2**31 - 1:
        return value
    if expected_type is str:
        raise ValueError(f"{field} must be a non-empty string.")
    raise ValueError(f"{field} must be a positive 32-bit integer.")


def validate_book(payload, *, partial=False):
    """Validate fields from the course BOOKSTORE schema."""
    if not isinstance(payload, dict) or not payload:
        raise ValueError("Send a non-empty JSON object.")

    allowed = BOOK_FIELDS - {"isbn"} if partial else BOOK_FIELDS
    unknown = payload.keys() - allowed
    if unknown:
        raise ValueError(f"Unsupported fields: {', '.join(sorted(unknown))}.")

    if not partial:
        missing = {"isbn", "title"} - payload.keys()
        if missing:
            raise ValueError(f"Required fields: {', '.join(sorted(missing))}.")

    data = {field: validate_value(field, payload[field], str)
            for field in TEXT_FIELDS & payload.keys()}
    if "isbn" in data and not has_isbn_format(data["isbn"]):
        raise ValueError("isbn must be in ISBN-10 or ISBN-13 format.")

    for field in INTEGER_FIELDS & payload.keys():
        data[field] = validate_value(field, payload[field], int)

    for field in NESTED_FIELDS.keys() & payload.keys():
        value = payload[field]
        schema = NESTED_FIELDS[field]
        if not isinstance(value, dict) or value.keys() != schema.keys():
            raise ValueError(f"{field} must contain these fields: {', '.join(schema)}.")
        data[field] = {
            key: validate_value(f"{field}.{key}", value[key], expected_type)
            for key, expected_type in schema.items()
        }

    if "price" in payload:
        value = payload["price"]
        if type(value) not in (int, float) or not 0 <= value <= 10**12 or not math.isfinite(value):
            raise ValueError("price must be a number between 0 and 1 trillion.")
        data["price"] = value

    return data


def description_text(value):
    """Return a plain description from Open Library's string/object formats."""
    if isinstance(value, str) and value.strip():
        return value.strip()
    if isinstance(value, dict) and isinstance(value.get("value"), str):
        return value["value"].strip() or None
    return None


def normalized_title(value):
    """Normalize titles for a conservative metadata identity check."""
    if not isinstance(value, str):
        return ""
    decomposed = unicodedata.normalize("NFKD", value.casefold())
    without_marks = "".join(char for char in decomposed if not unicodedata.combining(char))
    return " ".join(re.findall(r"[a-z0-9]+", without_marks))


def titles_match(expected, candidate):
    """Accept exact titles, subtitle variants, or very close normalized titles."""
    expected_normalized = normalized_title(expected)
    candidate_normalized = normalized_title(candidate)
    if not expected_normalized or not candidate_normalized:
        return False
    if expected_normalized == candidate_normalized:
        return True
    shorter, longer = sorted((expected_normalized, candidate_normalized), key=len)
    if len(shorter) >= 8 and (longer.startswith(f"{shorter} ") or longer.endswith(f" {shorter}")):
        return True
    return SequenceMatcher(None, expected_normalized, candidate_normalized).ratio() >= 0.90


def open_library_json(path):
    """Fetch one low-volume JSON record from the official Open Library API."""
    request_object = Request(
        f"{OPEN_LIBRARY_BASE}{path}",
        headers={"Accept": "application/json", "User-Agent": OPEN_LIBRARY_USER_AGENT},
    )
    with urlopen(request_object, timeout=6) as response:
        return json.load(response)


def fetch_open_library_summary(isbn):
    """Look up an edition by ISBN, then read its work-level description."""
    normalized = isbn.replace("-", "")
    edition_path = f"/isbn/{quote(normalized, safe='')}.json"
    try:
        edition = open_library_json(edition_path)
    except HTTPError as error:
        if error.code == 404:
            return None
        raise

    summary = description_text(edition.get("description"))
    source_path = edition.get("key") if isinstance(edition.get("key"), str) else None
    if summary:
        return {"summary": summary, "source_url": f"{OPEN_LIBRARY_BASE}{source_path or edition_path.removesuffix('.json')}"}

    works = edition.get("works")
    work_path = works[0].get("key") if isinstance(works, list) and works and isinstance(works[0], dict) else None
    if not isinstance(work_path, str) or not re.fullmatch(r"/works/[A-Za-z0-9]+W", work_path):
        return None
    try:
        work = open_library_json(f"{work_path}.json")
    except HTTPError as error:
        if error.code == 404:
            return None
        raise
    summary = description_text(work.get("description"))
    return {"summary": summary, "source_url": f"{OPEN_LIBRARY_BASE}{work_path}"} if summary else None


def fetch_verified_open_library_cover(isbn, expected_title):
    """Return a cover only when the ISBN edition title matches MongoDB."""
    normalized_isbn = isbn.replace("-", "")
    edition_path = f"/isbn/{quote(normalized_isbn, safe='')}.json"
    try:
        edition = open_library_json(edition_path)
    except HTTPError as error:
        if error.code == 404:
            return None
        raise

    metadata_title = edition.get("title")
    if not titles_match(expected_title, metadata_title):
        return None

    covers = edition.get("covers")
    cover_id = next(
        (value for value in covers if type(value) is int and value > 0),
        None,
    ) if isinstance(covers, list) else None
    if cover_id is None:
        return None

    source_path = edition.get("key") if isinstance(edition.get("key"), str) else None
    return {
        "cover_url": f"https://covers.openlibrary.org/b/id/{cover_id}-L.jpg?default=false",
        "metadata_title": metadata_title,
        "source_url": f"{OPEN_LIBRARY_BASE}{source_path or edition_path.removesuffix('.json')}",
    }


def create_app(collection=None):
    app = Flask(__name__)
    summary_cache = {}
    cover_cache = {}
    if collection is None:
        uri = os.environ.get("MONGODB_URI")
        if not uri:
            raise RuntimeError("Set MONGODB_URI before starting Flask.")
        mongo = MongoClient(uri, serverSelectionTimeoutMS=5000)
        app.extensions["mongo"] = mongo
        collection = mongo["BOOKSTORE"]["books"]
    collection.create_index("isbn", unique=True)

    @app.errorhandler(ConnectionFailure)
    @app.errorhandler(OperationFailure)
    def database_error(error):
        app.logger.error("MongoDB operation failed (%s).", type(error).__name__)
        return jsonify(error="Database unavailable."), 503

    @app.get("/health")
    def health():
        collection.database.command("ping")
        return jsonify(status="ok")

    @app.get("/")
    def index():
        """Serve the browser interface from the same origin as the REST API."""
        return render_template("index.html")

    @app.get("/books")
    def list_books():
        books = collection.find({}, {"_id": 0}).sort("isbn")
        return jsonify(list(books))

    @app.get("/books/<isbn>")
    def get_book(isbn):
        book = collection.find_one({"isbn": isbn}, {"_id": 0})
        if book is None:
            return jsonify(error="Book not found."), 404
        return jsonify(book)

    @app.get("/book-summary/<isbn>")
    def book_summary(isbn):
        """Return external metadata without changing MongoDB or the source datasets."""
        if not has_isbn_format(isbn):
            return jsonify(error="isbn must be in ISBN-10 or ISBN-13 format."), 400
        normalized = isbn.replace("-", "")
        if normalized not in summary_cache:
            try:
                summary_cache[normalized] = fetch_open_library_summary(normalized)
            except (HTTPError, URLError, TimeoutError, json.JSONDecodeError, OSError):
                app.logger.warning("Open Library summary lookup failed for ISBN %s", normalized)
                return jsonify(error="Open Library is temporarily unavailable."), 502
        result = summary_cache[normalized]
        if result is None:
            return jsonify(summary=None, source="Open Library")
        return jsonify(**result, source="Open Library")

    @app.get("/book-cover/<isbn>")
    def book_cover(isbn):
        """Return a cover only after ISBN and title verification."""
        if not has_isbn_format(isbn):
            return jsonify(error="isbn must be in ISBN-10 or ISBN-13 format."), 400
        book = collection.find_one({"isbn": isbn}, {"_id": 0, "isbn": 1, "title": 1})
        if book is None:
            return jsonify(error="Book not found."), 404

        normalized_isbn = isbn.replace("-", "")
        cache_key = (normalized_isbn, normalized_title(book.get("title")))
        if cache_key not in cover_cache:
            try:
                cover_cache[cache_key] = fetch_verified_open_library_cover(
                    normalized_isbn,
                    book.get("title"),
                )
            except (HTTPError, URLError, TimeoutError, json.JSONDecodeError, OSError):
                app.logger.warning("Open Library cover lookup failed for ISBN %s", normalized_isbn)
                return jsonify(error="Open Library is temporarily unavailable."), 502

        result = cover_cache[cache_key]
        if result is None:
            return jsonify(cover_url=None, verified=False, source="Open Library")
        return jsonify(**result, verified=True, source="Open Library")

    @app.post("/books")
    def create_book():
        if not request.is_json:
            return jsonify(error="Content-Type must be application/json."), 415
        try:
            book = validate_book(request.get_json(silent=True))
        except ValueError as error:
            return jsonify(error=str(error)), 400
        try:
            collection.insert_one(book.copy())
        except DuplicateKeyError:
            return jsonify(error="This ISBN already exists."), 409
        return jsonify(book), 201, {"Location": url_for("get_book", isbn=book["isbn"])}

    @app.patch("/books/<isbn>")
    def update_book(isbn):
        if not request.is_json:
            return jsonify(error="Content-Type must be application/json."), 415
        try:
            changes = validate_book(request.get_json(silent=True), partial=True)
        except ValueError as error:
            return jsonify(error=str(error)), 400
        book = collection.find_one_and_update(
            {"isbn": isbn},
            {"$set": changes},
            projection={"_id": 0},
            return_document=ReturnDocument.AFTER,
        )
        if book is None:
            return jsonify(error="Book not found."), 404
        return jsonify(book)

    @app.delete("/books/<isbn>")
    def delete_book(isbn):
        if not collection.delete_one({"isbn": isbn}).deleted_count:
            return jsonify(error="Book not found."), 404
        return "", 204

    return app
