"""Tests for the rules that pick between the mobile and the standard interface."""

import importlib.util
from pathlib import Path
from typing import Optional

import pytest

# Loaded by path so these tests run without OctoPrint installed.
_SOURCE = Path(__file__).parent.parent / "octoprint_shadcn" / "ui_selection.py"
_spec = importlib.util.spec_from_file_location("ui_selection", _SOURCE)
ui_selection = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ui_selection)

IPHONE = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
)
ANDROID_PHONE = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"
)
ANDROID_TABLET = (
    "Mozilla/5.0 (Linux; Android 15; SM-X710) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
)
IPAD = (
    "Mozilla/5.0 (iPad; CPU OS 12_0 like Mac OS X) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/12.0 Mobile/15E148 Safari/604.1"
)
DESKTOP = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
)


@pytest.mark.parametrize(
    ("user_agent", "expected"),
    [
        (IPHONE, True),
        (ANDROID_PHONE, True),
        (ANDROID_TABLET, False),
        (IPAD, False),
        (DESKTOP, False),
        ("", False),
        (None, False),
    ],
)
def test_is_phone(user_agent: Optional[str], expected: bool) -> None:
    """Phones are detected; tablets, desktops and missing agents are not."""
    assert ui_selection.is_phone(user_agent) is expected


@pytest.mark.parametrize(
    ("requested", "remembered", "mode", "user_agent", "expected"),
    [
        # An explicit request beats everything else.
        ("standard", "mobile", "always", IPHONE, False),
        ("mobile", "standard", "never", DESKTOP, True),
        # The remembered choice beats the default mode.
        (None, "standard", "always", IPHONE, False),
        (None, "mobile", "never", DESKTOP, True),
        # Without a choice the default mode decides.
        (None, None, "auto", IPHONE, True),
        (None, None, "auto", DESKTOP, False),
        (None, None, "always", DESKTOP, True),
        (None, None, "never", IPHONE, False),
        # Unknown values are ignored.
        ("bogus", "bogus", "bogus", IPHONE, True),
        (None, None, None, DESKTOP, False),
    ],
)
def test_use_mobile_ui(
    requested: Optional[str],
    remembered: Optional[str],
    mode: Optional[str],
    user_agent: str,
    expected: bool,
) -> None:
    """Request, remembered choice and default mode apply in that order."""
    result = ui_selection.use_mobile_ui(requested, remembered, mode, user_agent)
    assert result is expected
