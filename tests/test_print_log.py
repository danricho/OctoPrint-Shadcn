"""Tests for the log of finished prints."""

import sqlite3
from contextlib import closing
from pathlib import Path

import pytest

from octoprint_shadcn.print_log import (
    PrintLog,
    PrintRecord,
    classify_result,
    describe_orientation,
)
from octoprint_shadcn.print_photos import PrintPhotos


def test_latest_prints_come_first(tmp_path: Path) -> None:
    """The order follows the end of the prints, not the order of logging."""
    log = PrintLog(tmp_path / "prints.db")
    for name, finished in (("b", 200.0), ("c", 300.0), ("a", 100.0)):
        log.add(PrintRecord(name, finished, None, "done"))
    assert [item["name"] for item in log.get_latest(2)] == ["c", "b"]
    assert log.count() == 3


def test_older_prints_are_imported_once(tmp_path: Path) -> None:
    """The import is remembered across restarts and keeps prints logged before it."""
    path = tmp_path / "prints.db"
    log = PrintLog(path)
    log.add(PrintRecord("new", 200.0, 60.0, "done"))
    assert log.needs_import()
    log.import_records([PrintRecord("old", 100.0, None, "unfinished")])
    reopened = PrintLog(path)
    assert not reopened.needs_import()
    assert [item["name"] for item in reopened.get_latest(9)] == ["new", "old"]


def test_failed_import_leaves_no_trace(tmp_path: Path) -> None:
    """An import that breaks off is undone, so that it can be repeated."""
    log = PrintLog(tmp_path / "prints.db")
    broken = PrintRecord(None, 100.0, None, "done")  # type: ignore[arg-type]
    try:
        log.import_records([PrintRecord("old", 100.0, None, "done"), broken])
    except Exception:
        pass
    assert log.needs_import()
    assert log.count() == 0


def test_results() -> None:
    """Cancelled prints are told apart from failed ones."""
    assert classify_result(True) == "done"
    assert classify_result(False, "cancelled") == "cancelled"
    assert classify_result(False, "error") == "failed"


def test_photos_are_remembered_and_dropped(tmp_path: Path) -> None:
    """Only the latest pictures are kept, and an upright one counts as a picture too."""
    log = PrintLog(tmp_path / "prints.db")
    ids = [log.add(PrintRecord(str(n), n, None, "done")) for n in range(4)]
    for print_id in ids[:3]:
        log.set_photo(print_id, "")
    assert log.drop_old_photos(2) == [ids[0]]
    assert [item["photo"] for item in log.get_latest(9)] == [None, "", "", None]
    assert describe_orientation(True, False, True) == "hr"


def test_log_without_photos_is_upgraded(tmp_path: Path) -> None:
    """A log from version 1.2.0 keeps its prints and can be opened repeatedly."""
    path = tmp_path / "prints.db"
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute(
            "CREATE TABLE prints (id INTEGER PRIMARY KEY, name TEXT NOT NULL, "
            "finished REAL NOT NULL, duration REAL, result TEXT NOT NULL)"
        )
        connection.execute("INSERT INTO prints VALUES (7, 'old', 1.0, 2.0, 'done')")
        connection.execute("PRAGMA user_version = 1")
    PrintLog(path)
    log = PrintLog(path)
    assert not log.needs_import()
    assert [(item["id"], item["photo"]) for item in log.get_latest(9)] == [(7, None)]


def test_only_pictures_are_saved(tmp_path: Path) -> None:
    """Error pages of a camera are refused and leave no file."""
    photos = PrintPhotos(tmp_path / "photos")
    photos.save(1, [b"\xff\xd8pic", b"ture"])
    assert photos.get_path(1).read_bytes() == b"\xff\xd8picture"
    for chunks in ([], [b"<html>"]):
        with pytest.raises(ValueError):
            photos.save(2, chunks)
    photos.delete([1, 2])
    assert not list((tmp_path / "photos").iterdir())
