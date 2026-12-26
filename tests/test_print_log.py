"""Tests for the log of finished prints."""

from pathlib import Path

from octoprint_shadcn.print_log import PrintLog, PrintRecord, classify_result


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
