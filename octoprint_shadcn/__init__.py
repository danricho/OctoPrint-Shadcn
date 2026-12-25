"""Phone-first alternative web interface for OctoPrint."""

import hashlib
from datetime import datetime
from pathlib import Path
from typing import Any

import flask
import octoprint.plugin

from .ui_selection import MODE_AUTO, normalize_choice, use_mobile_ui

UI_COOKIE = "shadcn_ui"
UI_COOKIE_MAX_AGE = 365 * 24 * 60 * 60
PACKAGE_FOLDER = Path(__file__).parent
# Bundled plugins that parts of the page rely on. Each part is left out without its plugin.
USED_PLUGINS = ("gcodeviewer", "pluginmanager", "softwareupdate")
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


class ShadcnPlugin(
    octoprint.plugin.UiPlugin,
    octoprint.plugin.SettingsPlugin,
    octoprint.plugin.TemplatePlugin,
    octoprint.plugin.AssetPlugin,
):
    """Serves the mobile interface and the controls to switch to and from it."""

    # ~~ SettingsPlugin

    def get_settings_defaults(self) -> dict[str, Any]:
        """Return the default plugin settings."""
        return {"default_mode": MODE_AUTO}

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
        return flask.make_response(
            flask.render_template(
                "octoprint_shadcn_index.jinja2",
                shadcn_version=self._plugin_version,
                github_url=GITHUB_URL,
                asset_hash=fingerprint_files(PACKAGE_FOLDER),
                has_gcode_viewer=self._has_plugin("gcodeviewer"),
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

    # ~~ Software update hook

    def get_update_information(self) -> dict[str, dict[str, Any]]:
        """Tell OctoPrint where to look for new releases and how to install them."""
        return {
            self._identifier: {
                "displayName": self._plugin_name,
                "displayVersion": self._plugin_version,
                "type": "github_release",
                "user": GITHUB_USER,
                "repo": GITHUB_REPO,
                "current": self._plugin_version,
                # The zip attached to the release, whose tag is the version number.
                "pip": (
                    GITHUB_URL
                    + "/releases/download/{target_version}/OctoPrint-Shadcn.zip"
                ),
            }
        }

    # ~~ Helpers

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
