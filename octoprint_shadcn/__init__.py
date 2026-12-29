"""Phone-first alternative web interface for OctoPrint."""

import hashlib
import threading
import time
from collections.abc import Iterator
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import flask
import octoprint.plugin
from octoprint.access.permissions import Permissions
from octoprint.events import Events
from octoprint.webcams import get_snapshot_webcam

from .print_log import (
    RESULT_DONE,
    RESULT_UNFINISHED,
    PrintLog,
    PrintRecord,
    classify_result,
    describe_orientation,
)
from .print_photos import PrintPhotos
from .ui_selection import MODE_AUTO, normalize_choice, use_mobile_ui

UI_COOKIE = "shadcn_ui"
UI_COOKIE_MAX_AGE = 365 * 24 * 60 * 60
PACKAGE_FOLDER = Path(__file__).parent
# Plugins that parts of the page rely on. Each part is left out without its plugin. All but
# tplinksmartplug come with OctoPrint.
USED_PLUGINS = ("gcodeviewer", "pluginmanager", "softwareupdate", "tplinksmartplug")
# Most prints handed out in one answer.
MAX_LISTED_PRINTS = 1000
# Pictures of prints kept on disk, usually a few hundred kilobytes each.
MAX_PHOTOS = 200
GITHUB_USER = "danricho"
GITHUB_REPO = "OctoPrint-Shadcn"
GITHUB_URL = f"https://github.com/{GITHUB_USER}/{GITHUB_REPO}"


def fingerprint_files(root: Path) -> str:
    """Return a short hash that changes with any template or static file under root."""
    digest = hashlib.sha256()
    for folder in ("static", "templates"):
        for path in sorted((root / folder).rglob("*")):
            if path.is_file():
                digest.update(path.relative_to(root).as_posix().encode())
                digest.update(path.read_bytes())
    return digest.hexdigest()[:12]


def split_version(version: str) -> tuple[str, bool]:
    """Return the version without its test mark, and whether it is a test build.

    Test builds are versioned like 1.4.0.dev202612290453, which is older than 1.4.0.
    """
    release, mark, _ = version.partition(".dev")
    return release, bool(mark)


def iterate_history(entries: dict[str, Any]) -> Iterator[PrintRecord]:
    """Yield the prints that OctoPrint has recorded for files, folder by folder."""
    for entry in entries.values():
        yield from iterate_history(getattr(entry, "children", None) or {})
        metadata = getattr(entry, "metadata", None)
        for item in metadata.history if metadata else ():
            yield PrintRecord(
                name=entry.display or entry.name,
                finished=item.timestamp.timestamp(),
                duration=item.printTime,
                result=RESULT_DONE if item.success else RESULT_UNFINISHED,
            )


class ShadcnPlugin(
    octoprint.plugin.UiPlugin,
    octoprint.plugin.SettingsPlugin,
    octoprint.plugin.TemplatePlugin,
    octoprint.plugin.AssetPlugin,
    octoprint.plugin.StartupPlugin,
    octoprint.plugin.EventHandlerPlugin,
    octoprint.plugin.SimpleApiPlugin,
):
    """Serves the mobile interface and logs finished prints for it."""

    def __init__(self) -> None:
        """Start without a print log, whose folder is only known after startup."""
        super().__init__()
        self._print_log: Optional[PrintLog] = None
        self._photos: Optional[PrintPhotos] = None

    # ~~ SettingsPlugin

    def get_settings_defaults(self) -> dict[str, Any]:
        """Return the default plugin settings."""
        return {"default_mode": MODE_AUTO, "take_photos": True}

    # ~~ AssetPlugin

    def get_assets(self) -> dict[str, list[str]]:
        """Return no assets for the standard interface.

        The mixin is still required: it makes OctoPrint serve the static folder.
        """
        return {}

    # ~~ TemplatePlugin

    def get_template_configs(self) -> list[dict[str, Any]]:
        """Register the navbar button and settings page of the standard interface."""
        return [
            {
                "type": "navbar",
                "template": "octoprint_shadcn_navbar.jinja2",
                "custom_bindings": True,
            },
            {
                "type": "settings",
                "name": "Shadcn UI",
                "template": "octoprint_shadcn_settings.jinja2",
                "custom_bindings": False,
            },
        ]

    # ~~ UiPlugin

    def will_handle_ui(self, request: flask.Request) -> bool:
        """Decide whether this request gets the mobile interface."""
        # The setup wizards only exist in the standard interface.
        if self._settings.global_get_boolean(["server", "firstRun"]):
            return False

        requested = normalize_choice(request.args.get("ui"))
        if requested is not None:
            self._remember_choice(requested)

        wants_mobile = use_mobile_ui(
            requested,
            request.cookies.get(UI_COOKIE),
            self._settings.get(["default_mode"]),
            request.user_agent.string,
        )
        return wants_mobile and not self._is_wizard_pending()

    def on_ui_render(
        self, now: datetime, request: flask.Request, render_kwargs: dict[str, Any]
    ) -> flask.Response:
        """Render the mobile interface.

        OctoPrint caches the result across users, so nothing user-specific may be
        rendered here.
        """
        version, is_test_build = split_version(self._plugin_version)
        return flask.make_response(
            flask.render_template(
                "octoprint_shadcn_index.jinja2",
                shadcn_version=version,
                is_test_build=is_test_build,
                github_url=GITHUB_URL,
                asset_hash=fingerprint_files(PACKAGE_FOLDER),
                has_gcode_viewer=self._has_plugin("gcodeviewer"),
                has_smart_plug=self._has_plugin("tplinksmartplug"),
                has_plugin_manager=self._has_plugin("pluginmanager"),
                has_software_update=self._has_plugin("softwareupdate"),
                **render_kwargs,
            )
        )

    def get_ui_additional_etag(self, default_additional: list[Any]) -> list[Any]:
        """Invalidate cached pages when this plugin, its files or a used plugin change."""
        return list(default_additional) + [
            self._plugin_version,
            fingerprint_files(PACKAGE_FOLDER),
            *(str(self._has_plugin(identifier)) for identifier in USED_PLUGINS),
        ]

    def get_ui_preemptive_caching_enabled(self) -> bool:
        """Skip caching at server startup, the page is cheap to render."""
        return False

    # ~~ StartupPlugin

    def on_after_startup(self) -> None:
        """Open the print log and fill it with older prints the first time."""
        try:
            folder = Path(self.get_plugin_data_folder())
            log = PrintLog(folder / "prints.db")
            self._photos = PrintPhotos(folder / "photos")
            needs_import = log.needs_import()
        except Exception:
            self._logger.exception("Could not open the print log")
            return
        self._print_log = log
        if needs_import:
            # Reading the records of many files takes a while on a Pi.
            threading.Thread(
                target=self._import_history, args=(log, time.time()), daemon=True
            ).start()

    # ~~ EventHandlerPlugin

    def on_event(self, event: str, payload: Any) -> None:
        """Log every print that ends, and take a picture of it."""
        if event not in (Events.PRINT_DONE, Events.PRINT_FAILED):
            return
        if self._print_log is None or not payload:
            return
        try:
            print_id = self._print_log.add(
                PrintRecord(
                    name=payload.get("name") or "",
                    finished=time.time(),
                    duration=payload.get("time") or None,
                    result=classify_result(
                        event == Events.PRINT_DONE, payload.get("reason")
                    ),
                )
            )
        except Exception:
            self._logger.exception("Could not log the print")
            return
        self._announce_prints()
        # The camera may take a while to answer.
        threading.Thread(
            target=self._take_photo, args=(print_id,), daemon=True
        ).start()

    # ~~ SimpleApiPlugin

    def is_api_protected(self) -> bool:
        """Leave access to the permission check, as guests may be allowed to see files."""
        return False

    def on_api_get(self, request: flask.Request) -> flask.Response:
        """Return the latest prints and the number of all prints, or one picture."""
        if not Permissions.FILES_LIST.can():
            flask.abort(403)
        if self._print_log is None or self._photos is None:
            flask.abort(503, description="The print log is not available.")
        can_see_photos = Permissions.WEBCAM.can()
        if "photo" in request.args:
            if not can_see_photos:
                flask.abort(403)
            path = self._photos.get_path(request.args.get("photo", 0, type=int))
            if not path.is_file():
                flask.abort(404)
            return flask.send_file(path, mimetype="image/jpeg")
        limit = request.args.get("limit", default=0, type=int)
        limit = min(max(limit, 0), MAX_LISTED_PRINTS)
        prints = self._print_log.get_latest(limit)
        if not can_see_photos:
            prints = [{**item, "photo": None} for item in prints]
        return flask.jsonify(prints=prints, total=self._print_log.count())

    # ~~ Software update hook

    def get_update_information(self) -> dict[str, dict[str, Any]]:
        """Tell OctoPrint where to look for new releases and how to install them."""
        version, is_test_build = split_version(self._plugin_version)
        return {
            self._identifier: {
                "displayName": self._plugin_name,
                "displayVersion": f"{version} (test build)" if is_test_build else version,
                "type": "github_release",
                "user": GITHUB_USER,
                "repo": GITHUB_REPO,
                # With the test mark, so that a test build is offered its own release.
                "current": self._plugin_version,
                # The zip attached to the release, whose tag is the version number.
                "pip": (
                    GITHUB_URL
                    + "/releases/download/{target_version}/OctoPrint-Shadcn.zip"
                ),
            }
        }

    # ~~ Helpers

    def _import_history(self, log: PrintLog, before: float) -> None:
        """Take over the prints that OctoPrint recorded before the given time.

        Later ones are logged by this plugin itself.
        """
        try:
            storages = self._file_manager.list_storage_entries()
            records = [
                record
                for entries in storages.values()
                for record in iterate_history(entries)
                if record.finished < before
            ]
            log.import_records(records)
        except Exception:
            # It is tried again at the next start.
            self._logger.exception("Could not take over older prints")
            return
        self._logger.info("Took over %d older prints", len(records))
        self._announce_prints()

    def _take_photo(self, print_id: int) -> None:
        """Take a picture of a print that has just ended, if a camera can do that."""
        if not self._settings.get_boolean(["take_photos"]):
            return
        if not self._settings.global_get_boolean(["webcam", "webcamEnabled"]):
            return
        try:
            webcam = get_snapshot_webcam()
            if webcam is None or not webcam.config.canSnapshot:
                return
            config = webcam.config
            chunks = webcam.providerPlugin.take_webcam_snapshot(config.name)
            self._photos.save(print_id, chunks)
            self._print_log.set_photo(
                print_id,
                describe_orientation(config.flipH, config.flipV, config.rotate90),
            )
            self._photos.delete(self._print_log.drop_old_photos(MAX_PHOTOS))
        except Exception:
            self._logger.exception("Could not take a picture of the print")
            return
        self._announce_prints()

    def _announce_prints(self) -> None:
        """Tell open pages that the print log has changed."""
        self._plugin_manager.send_plugin_message(
            self._identifier, {"type": "prints_changed"}
        )

    def _has_plugin(self, identifier: str) -> bool:
        """Tell whether a plugin that a part of the page relies on is enabled."""
        return self._plugin_manager.get_plugin_info(identifier) is not None

    def _remember_choice(self, choice: str) -> None:
        """Store the device's interface choice in a cookie on the response."""

        @flask.after_this_request
        def set_choice_cookie(response: flask.Response) -> flask.Response:
            """Attach the cookie to whichever response ends up being sent."""
            response.set_cookie(
                UI_COOKIE, choice, max_age=UI_COOKIE_MAX_AGE, httponly=True
            )
            return response

    def _is_wizard_pending(self) -> bool:
        """Tell whether any plugin has a setup wizard waiting to be completed."""
        seen = self._settings.global_get(["server", "seenWizards"]) or {}
        wizard_type = octoprint.plugin.WizardPlugin
        for wizard in self._plugin_manager.get_implementations(wizard_type):
            try:
                if wizard.is_wizard_required() and not wizard_type.is_wizard_ignored(
                    seen, wizard
                ):
                    return True
            except Exception:
                self._logger.exception(
                    "Could not check the wizard of plugin %s", wizard._identifier
                )
        return False


__plugin_name__ = "Shadcn UI"
__plugin_pythoncompat__ = ">=3.9,<4"
__plugin_implementation__ = ShadcnPlugin()
__plugin_hooks__ = {
    "octoprint.plugin.softwareupdate.check_config": (
        __plugin_implementation__.get_update_information
    ),
}
