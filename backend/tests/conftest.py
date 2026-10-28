import os
import sys
import tempfile

# Isolate tests from any real database. If DATABASE_URL is set (e.g. a throwaway local
# PostgreSQL), the same suite runs against PostgreSQL instead of SQLite.
if not os.getenv("DATABASE_URL"):
    os.environ["DB_PATH"] = os.path.join(tempfile.mkdtemp(prefix="metricheck-test-"), "test.db")
os.environ.setdefault("CORS_ORIGINS", "http://localhost:5173,https://metricheck-ai.vercel.app")
os.environ.setdefault("CORS_ORIGIN_REGEX", r"^https://metricheck(-ai)?-[a-z0-9]+-metricheck-ai\.vercel\.app$")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import pytest  # noqa: E402
from app import storage  # noqa: E402
from app.rules import DEFAULT_RULES  # noqa: E402


@pytest.fixture(autouse=True)
def _clean_db():
    storage.reset_all(DEFAULT_RULES)
    yield
