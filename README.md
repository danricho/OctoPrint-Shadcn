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
- **Files:** browse, search, upload, print, load, download, delete.
- **More:** updates and changelog of this plugin, printer connection, terminal, system commands, plugin
  installation from a zip, theme, login, interface switch.
- **Large windows:** two or three screens side by side. Arrows at the sides, the bottom bar or a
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
under **More > Install plugin from file**, and restart OctoPrint when asked. This works for any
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

## Future improvements

- **Print history:** a screen that lists past prints with the file, duration, result and filament
  used. It would appear only when a plugin that records this is installed, most likely
  [PrintJobHistory](https://github.com/vojtakaniok/OctoPrint-PrintJobHistory).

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
