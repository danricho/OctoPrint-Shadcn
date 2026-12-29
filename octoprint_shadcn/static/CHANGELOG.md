# Changelog

Newest version first. Version numbers match `pyproject.toml`.

## 1.4.0 - 2026-12-29

### Added

- Feed modifiers card on the Control screen: changes the speed and flow in percent, also during a
  print. Needs a printer with Marlin firmware.
- Pause switch in the terminal: holds the output still, for example to find an answer. Sending a
  command resumes it.
- **Copy last 15 seconds** in the terminal: copies the latest lines, oldest first, without those that
  are hidden. While paused, it copies the lines before the pause.
- **Hide sent** and **Hide ok** switches in the terminal: hide everything that is sent to the printer,
  and its plain confirmations. Remembered per device.
- The Z offset can be read, changed and saved during a print. A change moves the nozzle right away,
  after a warning, and is marked as not saved: it lasts until the printer is turned off, unless
  you save it. If the printer does not report the new value, the card is locked until the print ends,
  so that steps cannot add up unnoticed.
- The state at the top of every screen includes the percentage while printing or paused.
- The Status screen shows how much of the file has been printed, and its size.
- Setting that turns off the pictures in the print history, in the standard interface under
  **Settings > Shadcn UI**. They stay on by default.
- Test builds show a **Test** badge next to the version on the More screen, and are offered the
  release of the same version as an update.

### Changed

- The G-code viewer on the Status screen no longer repeats the file name.
- While printing, the Move and Extruder cards shrink to their title, and the Motors off button is
  hidden. They return when the print is paused or has ended.
- The terminal shows the newest line first, and the command field is at the top. The on-screen
  keyboard no longer covers it.
- The Heaters card says that a tap on a heater changes its target.
- During a print, temperature presets, **All off** and turning off a heater ask first.
- A hot hotend no longer locks the printer power. The card warns about it, and **Turn off** asks with
  the last known temperature. Both buttons stay locked during a print.
- Phones show the page upright only. Held sideways, they ask to be turned. The full-screen video still
  works both ways, and tablets are not affected.

### Fixed

- With the on-screen keyboard open, the title of the terminal could be behind the phone's status bar.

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
