# Changelog

Newest version first. Version numbers match `pyproject.toml`.

## 1.3.0 - 2026-12-27

### Added

- Pictures in the print history: when a print ends, the plugin takes one with the camera. The history
  shows it small, and large after a tap. Needs a snapshot address in OctoPrint's webcam settings.

## 1.2.0 - 2026-12-27

### Added

- Layout dialog in the settings: changes the order of the cards and moves them between the screens
  and the settings. A card can be in several places. The layout is saved with the user's account. A
  screen without cards is hidden.
- Setting for one, two or three screens side by side, saved per device.

### Changed

- **Connect printer** on the Status screen connects right away instead of opening the More screen.
- The connection type, port, baud rate and printer profile moved from the settings to the printer
  connection card. They show while the printer is disconnected.
- Printer power has a Disconnect button. The printer has to be disconnected before it can be turned
  off, and both are locked during a print and while the hotend is hot.
- The cards History and Presets are now called Temp history and Temp presets.

### Fixed

- A changed connection type, port, baud rate or printer profile was forgotten when the page was
  reloaded. Connecting now also saves it in OctoPrint.
- While the printer was switched off, its port was shown as Auto.

## 1.1.0 - 2026-12-26

### Added

- Printer power on the More screen: turns the printer's smart plug on and off through the
  [TPLinkSmartplug](https://github.com/jneilliii/OctoPrint-TPLinkSmartplug) plugin. Turning off is
  locked during a print and while the hotend is hot.
- Settings dialog, opened from the More screen.
- Z offset in the settings: read it from the printer, change it in small steps and save it. Needs
  Marlin firmware and a bed probe, and is locked during a print.

- Print history below the files: name, print time and result of every print, also after its file was
  deleted. It starts with the prints that OctoPrint has recorded for the files that still exist.

### Changed

- The terminal and the restart, reboot and shutdown commands open in the same kind of dialog as the
  settings.
- The Files screen shows six files at first and more on request.
- The connection type, the printer profile, the appearance and the plugin installation from a zip
  file moved from the More screen to the settings.
- A changed connection type or printer profile is kept until the page is reloaded.

### Fixed

- Messages were hidden behind an open dialog.

## 1.0.1 - 2026-12-26

### Added

- The changelog can be read on the More screen, linked next to the version number.
- The README says that the plugin was developed with AI assistance.

## 1.0.0 - 2026-12-25

First public release.

- Phone-first interface with Status, Temps, Control, G-code, Files and More screens.
- Two or three screens side by side on large windows.
- Live video (MJPEG, HLS, WebRTC), with a full-screen view that shows the print summary.
- Live G-code viewer based on OctoPrint's bundled GCode Viewer plugin.
- Header and navigation stay in place while a screen scrolls, and text outside input fields
  cannot be selected by accident.
- Light and dark theme.
- Update notices with one-tap installation, through OctoPrint's bundled Software Update plugin.
- Plugin installation from a zip file on the More screen, through OctoPrint's bundled Plugin
  Manager.
- Switching between this and the standard interface, remembered per device.

See [Limitations](../../README.md#limitations) for what still needs the standard interface.
