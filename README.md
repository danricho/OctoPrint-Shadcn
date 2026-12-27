# OctoPrint Shadcn UI

An alternative web interface for [OctoPrint](https://octoprint.org), built for phones. It is
styled with [Basecoat](https://basecoatui.com) (shadcn/ui without React). The standard
interface stays installed and is one tap away.

![The interface in a desktop browser and on a phone](docs/screenshots/overview.png)

## Features

- **Status:** progress, time left, current and total height, temperatures, live video, pause,
  resume, cancel. The G-code viewer opens in an expander below the video.
- **Temps:** heater targets, presets, live history chart.
- **Control:** jog, home, extrude, fan, motors off. Live video stays pinned above the controls.
  Movement is locked while printing.
- **G-code:** the current layer drawn live as it prints, with layer and progress sliders, pinch
  zoom, and the view options of the standard viewer.
- **Files:** browse, search, upload, print, load, download, delete. Print history below the files.
- **More:** updates and changelog of this plugin, printer power, printer connection with port and
  baud rate, terminal, settings, system commands, login, interface switch.
- **Settings:** Z offset of the bed probe, theme, layout, plugin installation from a zip.
- **Your layout:** arrange the cards on the screens and in the settings under **More > Settings >
  Change layout**. A card can be in several places; when two of them are in sight, it shows in the
  leftmost. The layout is saved with your OctoPrint account, so other devices get it after a reload.
- **Large windows:** two or three screens side by side, depending on the window size or your choice
  in the settings. Arrows at the sides, the bottom bar or a
  trackpad move by one screen.
- **Full-screen video:** shows the print summary on top of the picture during a job.

Video supports MJPEG, HLS and WebRTC streams from cameras configured in OctoPrint. All styles,
scripts and fonts are bundled, so a phone without internet access works too.

## Screenshots

The pictures show sample data and a drawn camera image.

### Phone

|                                                           Status                                                           |                                                         Temps                                                         |                                                           Control                                                            |
| :------------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------------------------------: |
| <img src="docs/screenshots/phone-status.png" width="240" alt="Status screen with live video, progress and temperatures" /> | <img src="docs/screenshots/phone-temps.png" width="240" alt="Temps screen with heaters, history chart and presets" /> | <img src="docs/screenshots/phone-control.png" width="240" alt="Control screen with live video above the movement buttons" /> |

|                                                        G-code                                                        |                                                         Files                                                         |
| :------------------------------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------------------------------------: |
| <img src="docs/screenshots/phone-gcode.png" width="240" alt="G-code screen drawing the current layer, dark theme" /> | <img src="docs/screenshots/phone-files.png" width="240" alt="Files screen with folders and thumbnails, dark theme" /> |

Full-screen video with the print summary:

<img src="docs/screenshots/phone-video.png" width="600" alt="Full-screen video on a phone held sideways" />

### Desktop

Status, Temps and Control in the light theme:

![Three screens side by side in a desktop browser, light theme](docs/screenshots/pc-light.png)

Control, G-code and Files in the dark theme:

![Three screens side by side in a desktop browser, dark theme](docs/screenshots/pc-dark.png)

## Compatibility

|           |                                                                            |
| --------- | -------------------------------------------------------------------------- |
| OctoPrint | 2.0.0 or newer. Version 1.x is not supported.                              |
| Python    | 3.9 or newer                                                               |
| Plugins   | The G-code screen needs the bundled **GCode Viewer** plugin, on by default |

## Installation

In OctoPrint, open **Settings > Plugin Manager > Get More > ... from URL**, enter this address,
and restart OctoPrint when asked:

```
https://github.com/danricho/OctoPrint-Shadcn/releases/latest/download/OctoPrint-Shadcn.zip
```

OctoPrint looks for new versions about once a day. The mobile interface then shows a dot on
**More**, where **Update now** installs the version and restarts OctoPrint. The standard interface
offers it too, under **Settings > Software Update**. Your settings are kept.

An update can also be installed by hand from the mobile interface: download the zip, choose it
under **More > Settings > Install plugin from file**, and restart OctoPrint when asked. This works for any
plugin, needs the bundled **Plugin Manager** and the permission to install plugins, and is locked
during a print.

## Switching interfaces

| From     | How                                                |
| -------- | -------------------------------------------------- |
| Standard | **Mobile interface** in the navigation bar         |
| Mobile   | **More > Session > Switch to standard interface**  |
| Anywhere | Open `/?ui=standard` or `/?ui=mobile` in a browser |

Each device remembers its choice in a cookie. Devices without a choice follow
**Settings > Shadcn UI**: phones only (default), every device, or never.

Setup wizards always open in the standard interface.

## G-code viewer

The viewer uses the engine of OctoPrint's bundled **GCode Viewer** plugin. It is hidden when that
plugin is disabled or the user lacks the GCODE viewer or file download permission.

- The same viewer is on the Status screen, below the video. It does nothing while collapsed.
- The file is downloaded when the viewer is first opened. Files above the size limits in
  **Settings > GCode Viewer** (2 MB on phones by default) are only loaded after a tap.
- The drawing follows OctoPrint's position in the file, which runs slightly ahead of the nozzle
  because printers buffer moves.
- Files that OctoPrint cannot download, such as most files on a printer's SD card, cannot be
  shown.

## Printer power

**More > Printer power** turns the printer on and off through a TP-Link Kasa or Tapo smart plug. It
appears when the [TPLinkSmartplug](https://github.com/jneilliii/OctoPrint-TPLinkSmartplug) plugin is
installed and set up, for users with that plugin's permission to control plugs.

- The printer has to be disconnected before it can be turned off. **Disconnect** is next to **Turn
  off** and locked during a print, while the hotend heats, and until the hotend has cooled below
  50 °C, because its fan needs power. This applies to every plug in the list.
- Without a connection to the printer, the temperature is unknown. Check it before turning off.
- Connecting after turning on follows the plug's **Auto Connect** setting in TPLinkSmartplug.
- The computer that runs OctoPrint needs its own power supply, not one behind the plug.
- Some newer Tapo firmware uses a login method (TPAP) that TPLinkSmartplug does not support yet.

## Print history

The plugin logs every print that ends, with its name, print time and result. The latest six are listed
below the files, **More** shows older ones. The log stays when a file is deleted.

- At the first start, the plugin takes over the prints that OctoPrint has recorded for the files that
  still exist. OctoPrint does not tell cancelled from failed prints there, so both show as **Not
  finished**, without a print time.
- A print that ends because OctoPrint itself stops, for example in a power cut, is not logged.
- When a print ends, also a cancelled or failed one, the plugin takes a picture with the camera. Tap
  the print to see it large. This needs a **Snapshot URL** in OctoPrint's settings under **Classic
  Webcam**, or another camera plugin that can take snapshots. The latest 200 pictures are kept, for
  users who may see the webcam.
- The log is `data/octoprint_shadcn/prints.db` in OctoPrint's folder. The pictures are in `photos`
  next to it. Both are part of OctoPrint's backups.

## Z offset

**More > Settings > Z offset** reads the offset of the bed probe from the printer (`M851`), changes
it and saves it in the printer (`M500`). It needs a printer with Marlin firmware and a bed probe, and
the permissions to control the printer and to see the terminal.

- A lower value moves the nozzle closer to the bed. Change it in small steps and watch the first
  layer, because a nozzle that is too low scrapes the bed.
- A new value applies the next time the printer homes. It cannot be changed during a print.
- `M500` also saves any other settings that were changed in the printer but not saved yet.

## Limitations

- The current height is the last Z position sent to the printer, so it jumps briefly when the
  slicer lifts the nozzle for travel. The total height needs OctoPrint's file analysis.
- OctoPrint settings, updates of OctoPrint and other plugins, plugin management other than
  installing a zip, timelapses and tabs added by other plugins are only available in the standard
  interface.
- Cameras whose plugin does not publish a plain stream address are not shown.
- Printer connectors that need free-text settings must be set up once, with **Save connection
  settings**, in the standard interface.
- The mobile interface is in English only.

## Potential Future improvements

- **More smart plugs:** printer power through
  [PSU Control](https://github.com/kantlivelong/OctoPrint-PSUControl), which covers many other
  brands.
- **Height adjustment during a print:** small steps with `M290` for printers that support it, next
  to the Z offset in the settings.

## Development

```bash
pip install -e .   # inside OctoPrint's environment
pytest             # tests/test_plugin.py needs OctoPrint installed
npx prettier --check octoprint_shadcn/static
```

There is no build step. See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and
[CHANGELOG.md](octoprint_shadcn/static/CHANGELOG.md) for the changes in each version.

## AI assistance

This plugin was developed with the assistance of AI (Anthropic's Claude), which was used for the
code, the tests and the documentation. Please report anything that does not work as described in
the [issues](https://github.com/danricho/OctoPrint-Shadcn/issues).

## Licence

[MIT](LICENSE). Bundled third-party assets keep their own licences, stored next to them in
`octoprint_shadcn/static/vendor`:

| Asset              | Licence     |
| ------------------ | ----------- |
| Basecoat 1.5.2     | MIT         |
| Tailwind CSS 4.3.5 | MIT         |
| Lucide icons       | ISC and MIT |
| Cairo font         | SIL OFL 1.1 |

This is a community plugin. It is not affiliated with OctoPrint, shadcn/ui or Basecoat.
