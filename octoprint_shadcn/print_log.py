"""Log of finished prints in a small database, free of OctoPrint imports."""

import sqlite3
from collections.abc import Iterable, Iterator
from contextlib import closing, contextmanager
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Optional

RESULT_DONE = "done"
RESULT_CANCELLED = "cancelled"
RESULT_FAILED = "failed"
# Taken over from OctoPrint's records, which do not tell cancelled from failed prints.
RESULT_UNFINISHED = "unfinished"

# Value of the database's version field once older prints have been taken over.
IMPORTED = 1


@dataclass(frozen=True)
class PrintRecord:
    """A print that has ended, whether it succeeded or not."""

    name: str
    # Unix time at which the print ended.
    finished: float
    # Print time in seconds, if known.
    duration: Optional[float]
    result: str


def classify_result(is_success: bool, reason: Optional[str] = None) -> str:
    """Return the result to log for a print, given OctoPrint's reason for a failure."""
    if is_success:
        return RESULT_DONE
    return RESULT_CANCELLED if reason == "cancelled" else RESULT_FAILED


def describe_orientation(flip_h: bool, flip_v: bool, rotate_90: bool) -> str:
    """Return a letter for each correction that a camera's pictures need."""
    corrections = {"h": flip_h, "v": flip_v, "r": rotate_90}
    return "".join(letter for letter, is_needed in corrections.items() if is_needed)


class PrintLog:
    """Stores the prints. Every call opens the file anew, so any thread may use it."""

    def __init__(self, path: Path) -> None:
        """Open the log at the given path and create it if it does not exist."""
        self._path = path
        with self._connect() as connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS prints ("
                "id INTEGER PRIMARY KEY, name TEXT NOT NULL, finished REAL NOT NULL, "
                "duration REAL, result TEXT NOT NULL)"
            )
            # Logs from before version 1.3.0 lack this column. It is null without a
            # picture, and otherwise tells how to turn it, as in describe_orientation.
            columns = connection.execute("PRAGMA table_info(prints)").fetchall()
            if "photo" not in [column[1] for column in columns]:
                connection.execute("ALTER TABLE prints ADD COLUMN photo TEXT")

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        """Provide a connection that commits on success and is closed in any case."""
        with closing(sqlite3.connect(self._path, timeout=10)) as connection:
            with connection:
                yield connection

    @staticmethod
    def _insert(connection: sqlite3.Connection, records: Iterable[PrintRecord]) -> None:
        """Insert records through an open connection."""
        connection.executemany(
            "INSERT INTO prints (name, finished, duration, result) "
            "VALUES (:name, :finished, :duration, :result)",
            [asdict(record) for record in records],
        )

    def add(self, record: PrintRecord) -> int:
        """Add a print and return its number."""
        with self._connect() as connection:
            self._insert(connection, [record])
            return connection.execute("SELECT last_insert_rowid()").fetchone()[0]

    def set_photo(self, print_id: int, orientation: str) -> None:
        """Remember that there is a picture of a print, and how to turn it."""
        with self._connect() as connection:
            connection.execute(
                "UPDATE prints SET photo = ? WHERE id = ?", (orientation, print_id)
            )

    def drop_old_photos(self, kept: int) -> list[int]:
        """Forget all but the latest pictures and return the numbers of their prints."""
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT id FROM prints WHERE photo IS NOT NULL "
                "ORDER BY finished DESC, id DESC LIMIT -1 OFFSET ?",
                (kept,),
            ).fetchall()
            connection.executemany("UPDATE prints SET photo = NULL WHERE id = ?", rows)
        return [row[0] for row in rows]

    def needs_import(self) -> bool:
        """Tell whether older prints still have to be taken over."""
        with self._connect() as connection:
            version = connection.execute("PRAGMA user_version").fetchone()[0]
        return version < IMPORTED

    def import_records(self, records: Iterable[PrintRecord]) -> None:
        """Take over older prints, and remember that this has been done."""
        with self._connect() as connection:
            self._insert(connection, records)
            connection.execute(f"PRAGMA user_version = {IMPORTED}")

    def get_latest(self, limit: int) -> list[dict[str, Any]]:
        """Return the latest prints, newest first."""
        with self._connect() as connection:
            connection.row_factory = sqlite3.Row
            rows = connection.execute(
                "SELECT id, name, finished, duration, result, photo FROM prints "
                "ORDER BY finished DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [dict(row) for row in rows]

    def count(self) -> int:
        """Return the number of logged prints."""
        with self._connect() as connection:
            return connection.execute("SELECT COUNT(*) FROM prints").fetchone()[0]
