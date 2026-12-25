"""Tests for the plugin's request handling. Skipped without OctoPrint installed."""

import logging
from pathlib import Path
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
    for enabled in ("gcodeviewer", "pluginmanager", "softwareupdate", None):
        plugin = ShadcnPlugin()
        plugin._plugin_version = "1"
        plugin._plugin_manager = StubPluginManager([])
        plugin._plugin_manager.get_plugin_info = lambda identifier, enabled=enabled: (
            object() if identifier == enabled else None
        )
        for identifier in octoprint_shadcn.USED_PLUGINS:
            assert plugin._has_plugin(identifier) is (identifier == enabled)
        etags.add(tuple(plugin.get_ui_additional_etag([])))
    assert len(etags) == 4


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
