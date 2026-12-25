"""Rules deciding which interface a request gets. Free of OctoPrint imports."""

import re
from typing import Optional

UI_MOBILE = "mobile"
UI_STANDARD = "standard"

MODE_AUTO = "auto"
MODE_ALWAYS = "always"
MODE_NEVER = "never"

_PHONE_PATTERN = re.compile(r"Mobi|iPhone|iPod", re.IGNORECASE)
_TABLET_PATTERN = re.compile(r"iPad|Tablet", re.IGNORECASE)


def normalize_choice(value: Optional[str]) -> Optional[str]:
    """Return the value if it names a known interface, otherwise None."""
    return value if value in (UI_MOBILE, UI_STANDARD) else None


def is_phone(user_agent: Optional[str]) -> bool:
    """Tell whether a user agent string belongs to a phone (tablets excluded)."""
    if not user_agent or _TABLET_PATTERN.search(user_agent):
        return False
    return bool(_PHONE_PATTERN.search(user_agent))


def use_mobile_ui(
    requested: Optional[str],
    remembered: Optional[str],
    mode: Optional[str],
    user_agent: Optional[str],
) -> bool:
    """Decide whether to serve the mobile interface.

    An explicit request wins over the device's remembered choice, which in turn
    wins over the default mode from the plugin settings.
    """
    choice = normalize_choice(requested) or normalize_choice(remembered)
    if choice is not None:
        return choice == UI_MOBILE
    if mode == MODE_ALWAYS:
        return True
    if mode == MODE_NEVER:
        return False
    return is_phone(user_agent)
