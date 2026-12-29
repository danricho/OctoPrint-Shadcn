"""Tests for the plugin's request handling. Skipped without OctoPrint installed."""

import logging
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Optional

import pytest

pytest.importorskip("octoprint")

import flask  # noqa: E402
import octoprint.plugin  # noqa: E402

import octoprint_shadcn  # noqa: E402
from octoprint_shadcn import UI_COOKIE, ShadcnPlugin, fingerprint_files  # noqa: E402


class StubSettings:
    """Minimal stand-in for the plugin settings object."""

    def __init__(self, mode: str, first_run: bool) -> None:
        """Store the values handed out to the plugin."""
        self.mode = mode
        self.first_run = first_run

    def get(self, path: list[str]) -> str:
        """Return the default mode, the only plugin setting."""
        return self.mode

    def global_get(self, path: list[str]) -> dict[str, Any]:
        """Report that no wizard has been seen yet."""
        return {}

    def global_get_boolean(self, path: list[str]) -> bool:
        """Return the first-run flag."""
        return self.first_run


class StubWizard(octoprint.plugin.WizardPlugin):
    """Wizard that always wants to be shown."""

    _identifier = "stub"

    def is_wizard_required(self) -> bool:
        """Request the wizard."""
        return True

    def get_wizard_version(self) -> int:
        """Return a version that has not been seen."""
        return 1


class StubPluginManager:
    """Hands out a fixed list of wizard plugins."""

    def __init__(self, wizards: list[StubWizard]) -> None:
        """Store the wizards."""
        self.wizards = wizards

    def get_implementations(self, *types: type) -> list[StubWizard]:
        """Return the wizards."""
        return self.wizards


def request_ui(
    query: str = "",
    cookie: Optional[str] = None,
    mode: str = "auto",
    first_run: bool = False,
    wizards: Optional[list[StubWizard]] = None,
) -> flask.Response:
    """Send a request through will_handle_ui; the body names the chosen interface."""
    plugin = ShadcnPlugin()
    plugin._settings = StubSettings(mode, first_run)
    plugin._plugin_manager = StubPluginManager(wizards or [])
    plugin._logger = logging.getLogger("test")

    app = flask.Flask(__name__)

    @app.route("/")
    def index() -> str:
        """Report the decision."""
        return "mobile" if plugin.will_handle_ui(flask.request) else "standard"

    client = app.test_client()
    if cookie:
        client.set_cookie(UI_COOKIE, cookie)
    return client.get(f"/{query}")


def test_switching_is_remembered() -> None:
    """An explicit switch takes effect at once and sets the cookie."""
    for choice in ("mobile", "standard"):
        response = request_ui(query=f"?ui={choice}")
        assert response.text == choice
        assert f"{UI_COOKIE}={choice}" in response.headers["Set-Cookie"]


def test_plain_request_sets_no_cookie() -> None:
    """Without an explicit switch the device keeps following the default mode."""
    response = request_ui(mode="always")
    assert response.text == "mobile"
    assert "Set-Cookie" not in response.headers


def test_cookie_is_honoured() -> None:
    """A remembered choice overrides the default mode."""
    assert request_ui(cookie="standard", mode="always").text == "standard"


def test_setup_uses_standard_ui() -> None:
    """First run and pending wizards are only possible in the standard interface."""
    assert request_ui(query="?ui=mobile", first_run=True).text == "standard"
    assert request_ui(mode="always", wizards=[StubWizard()]).text == "standard"


def test_page_follows_used_plugins() -> None:
    """Enabling or disabling a plugin the page relies on splits the page cache."""
    etags = set()
    for enabled in (*octoprint_shadcn.USED_PLUGINS, None):
        plugin = ShadcnPlugin()
        plugin._plugin_version = "1"
        plugin._plugin_manager = StubPluginManager([])
        plugin._plugin_manager.get_plugin_info = lambda identifier, enabled=enabled: (
            object() if identifier == enabled else None
        )
        for identifier in octoprint_shadcn.USED_PLUGINS:
            assert plugin._has_plugin(identifier) is (identifier == enabled)
        etags.add(tuple(plugin.get_ui_additional_etag([])))
    assert len(etags) == len(octoprint_shadcn.USED_PLUGINS) + 1


def test_fingerprint_follows_file_contents(tmp_path: Path) -> None:
    """Editing a style changes the hash, otherwise it stays stable."""
    style = tmp_path / "static" / "app.css"
    style.parent.mkdir()
    style.write_text("a")
    before = fingerprint_files(tmp_path)
    assert fingerprint_files(tmp_path) == before
    style.write_text("b")
    assert fingerprint_files(tmp_path) != before


def test_update_check_points_to_release_zip() -> None:
    """The update check is registered and resolves to the zip of a release."""
    plugin = octoprint_shadcn.__plugin_implementation__
    plugin._identifier = "octoprint_shadcn"
    plugin._plugin_name = "Shadcn UI"
    plugin._plugin_version = "1.0.0"

    hook = octoprint_shadcn.__plugin_hooks__[
        "octoprint.plugin.softwareupdate.check_config"
    ]
    check = hook()["octoprint_shadcn"]
    assert check["type"] == "github_release"
    assert check["current"] == "1.0.0"
    assert check["pip"].format(target_version="1.0.1") == (
        "https://github.com/danricho/OctoPrint-Shadcn"
        "/releases/download/1.0.1/OctoPrint-Shadcn.zip"
    )


def test_test_build_is_offered_its_release() -> None:
    """A test build is named as such and counts as older than its release."""
    version_check = pytest.importorskip(
        "octoprint.plugins.softwareupdate.version_checks.github_release"
    )
    plugin = ShadcnPlugin()
    plugin._identifier = "octoprint_shadcn"
    plugin._plugin_name = "Shadcn UI"
    for version, display, latest, is_current in (
        ("1.4.0.dev202612290453", "1.4.0 (test build)", "1.4.0", False),
        ("1.4.0.dev202612290453", "1.4.0 (test build)", "1.3.0", True),
        ("1.4.0", "1.4.0", "1.4.0", True),
    ):
        plugin._plugin_version = version
        check = plugin.get_update_information()["octoprint_shadcn"]
        assert check["displayVersion"] == display
        information = {
            "local": {"value": check["current"]},
            "remote": {"value": latest},
        }
        assert (
            version_check._is_current(
                information, "python", force_base=check.get("force_base", False)
            )
            is is_current
        )


def make_logging_plugin(folder: Path, entries: dict[str, Any]) -> ShadcnPlugin:
    """Return a plugin with a data folder, recorded files and collected messages."""
    plugin = ShadcnPlugin()
    plugin._identifier = "octoprint_shadcn"
    plugin._logger = logging.getLogger("test")
    plugin.messages = []
    plugin._plugin_manager = SimpleNamespace(
        send_plugin_message=lambda identifier, data: plugin.messages.append(data)
    )
    plugin._file_manager = SimpleNamespace(
        list_storage_entries=lambda: {"local": entries}
    )
    plugin.get_plugin_data_folder = lambda: str(folder)
    plugin._settings = SimpleNamespace(
        global_get_boolean=lambda path: True, get_boolean=lambda path: True
    )
    return plugin


def make_file(name: str, *prints: tuple[int, bool, Optional[float]]) -> SimpleNamespace:
    """Return a file with prints given as end time, success and print time."""
    history = [
        SimpleNamespace(
            timestamp=datetime.fromtimestamp(finished, timezone.utc),
            success=success,
            printTime=duration,
        )
        for finished, success, duration in prints
    ]
    metadata = SimpleNamespace(history=history)
    return SimpleNamespace(name=name, display=name, metadata=metadata)


def test_prints_are_logged_and_served(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Older and new prints are listed, newest first, for users who may see files."""
    folder = SimpleNamespace(
        name="f", display="f", children={"b": make_file("b", (200, False, None))}
    )
    files = {"a": make_file("a", (100, True, 60.0), (300, True, 61.0)), "f": folder}
    # Threads would make the test depend on timing.
    monkeypatch.setattr(
        octoprint_shadcn.threading,
        "Thread",
        lambda target, args, daemon: SimpleNamespace(start=lambda: target(*args)),
    )
    taken = []

    def take_snapshot(name: str) -> list[bytes]:
        """Return a picture for the first print and an error page after that."""
        taken.append(name)
        return [b"\xff\xd8"] if len(taken) == 1 else [b"error"]

    config = SimpleNamespace(
        name="cam", canSnapshot=True, flipH=False, flipV=True, rotate90=False
    )
    webcam = SimpleNamespace(
        config=config,
        providerPlugin=SimpleNamespace(take_webcam_snapshot=take_snapshot),
    )
    monkeypatch.setattr(octoprint_shadcn, "get_snapshot_webcam", lambda: webcam)
    plugin = make_logging_plugin(tmp_path, files)
    plugin.on_event("PrintDone", {"name": "too early"})
    plugin.on_after_startup()
    plugin.on_event("PrintDone", {"name": "c", "time": 90.5})
    plugin.on_event("PrintFailed", {"name": "d", "time": 5, "reason": "cancelled"})
    plugin.on_event("PrintStarted", {"name": "e"})
    # One for the import, one for each print, and one for the picture.
    assert len(plugin.messages) == 4
    assert taken == ["cam", "cam"]

    # A restart must not take over the older prints again.
    plugin = make_logging_plugin(tmp_path, files)
    plugin.on_after_startup()

    is_allowed = True
    may_watch = True
    monkeypatch.setattr(
        octoprint_shadcn,
        "Permissions",
        SimpleNamespace(
            FILES_LIST=SimpleNamespace(can=lambda: is_allowed),
            WEBCAM=SimpleNamespace(can=lambda: may_watch),
        ),
    )
    app = flask.Flask(__name__)
    app.add_url_rule("/", view_func=lambda: plugin.on_api_get(flask.request))
    answer = app.test_client().get("/?limit=4").json
    assert answer["total"] == 5
    assert [(item["name"], item["result"]) for item in answer["prints"]] == [
        ("d", "cancelled"),
        ("c", "done"),
        ("a", "done"),
        ("b", "unfinished"),
    ]
    assert [item["photo"] for item in answer["prints"]] == [None, "v", None, None]
    photo_url = f"/?photo={answer['prints'][1]['id']}"
    photo = app.test_client().get(photo_url)
    assert (photo.data, photo.mimetype) == (b"\xff\xd8", "image/jpeg")
    for query in ("999", "../prints.db"):
        assert app.test_client().get(f"/?photo={query}").status_code == 404
    may_watch = False
    assert app.test_client().get(photo_url).status_code == 403
    prints = app.test_client().get("/?limit=4").json["prints"]
    assert not any(item["photo"] for item in prints)
    assert app.test_client().get("/?limit=-1").json["prints"] == []
    is_allowed = False
    assert app.test_client().get("/?limit=4").status_code == 403


def test_no_picture_when_turned_off(monkeypatch: pytest.MonkeyPatch) -> None:
    """The camera is left alone when the setting is off. It is on by default."""
    plugin = ShadcnPlugin()
    assert plugin.get_settings_defaults()["take_photos"] is True
    plugin._settings = SimpleNamespace(
        global_get_boolean=lambda path: True,
        get_boolean=lambda path: path != ["take_photos"],
    )
    asked = []
    monkeypatch.setattr(
        octoprint_shadcn, "get_snapshot_webcam", lambda: asked.append(True)
    )
    plugin._take_photo(1)
    assert asked == []
