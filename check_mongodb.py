"""Check the MongoDB connection and inspect the BOOKSTORE collection names."""

import os
import sys

from pymongo import MongoClient
from pymongo.errors import PyMongoError


def main():
    uri = os.environ.get("MONGODB_URI")
    if not uri:
        print("Set MONGODB_URI before running this script.", file=sys.stderr)
        return 2

    try:
        with MongoClient(uri, serverSelectionTimeoutMS=5000) as client:
            client.admin.command("ping")
            print("Connected to MongoDB.")
            collections = sorted(client["BOOKSTORE"].list_collection_names())
    except (PyMongoError, ValueError) as error:
        print(f"MongoDB check failed ({type(error).__name__}).", file=sys.stderr)
        return 1

    if collections:
        print(f"BOOKSTORE collections: {', '.join(collections)}")
    else:
        print("BOOKSTORE has no collections yet. Use the course dataset to populate it.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
