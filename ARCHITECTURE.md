# Architecture

The plugin replaces the page OctoPrint serves at `/` through the official `UiPlugin`
mixin. Its only API endpoint serves the print history. For the rest, the page talks to OctoPrint's own REST API and push
socket.

## Choosing the interface

`will_handle_ui` runs on every request to `/`. The rules live in `ui_selection.py`.

```mermaid
flowchart TD
    A[Request to /] --> B{First run?}
    B -- yes --> S[Standard interface]
    B -- no --> C{?ui= given?}
    C -- yes --> D[Store choice in cookie] --> W
    C -- no --> E{Cookie set?}
    E -- yes --> W{Mobile wanted?}
    E -- no --> F[Default mode: phones, always, never] --> W
    W -- no --> S
    W -- yes --> G{Setup wizard pending?}
    G -- yes --> S
    G -- no --> M[Mobile interface]
```

- `?ui=standard` is evaluated on the server, so it works even if the mobile page breaks.
- If the plugin raises an error, OctoPrint logs it and serves the standard interface.
- OctoPrint caches the rendered page for all users. The template therefore contains no
  user data; everything personal is loaded through the API.
- Style and script addresses carry a hash of the plugin's files. The same hash is part of the
  page's ETag, so any changed file reaches browsers on the next page load, even if the version
  number stays the same.

## Data flow

```mermaid
flowchart LR
    subgraph Phone
        app[app.js] --> webcam[webcam.js]
        app --> chart[chart.js]
        app --> files[files.js]
        app --> gcode[gcode.js]
        app --> plugins[plugins.js]
        app --> history[history.js]
        app --> settings[settings.js]
        app --> power[power.js]
        app --> layout[layout.js]
        app --> updates[updates.js]
        gcode --> engine[Bundled GCode Viewer engine and worker]
        app & layout & files & history & plugins & settings & power & updates --> client[OctoPrint JS client]
    end
    client -- REST commands --> api[OctoPrint API]
    socket[Push socket] -- state, temperatures, logs, events, install results --> app
    engine -- G-code download --> api
    webcam -- video --> camera[Camera stream]
```

1. The socket's `connected` message delivers the permission list.
2. A passive login identifies the user, authorises the socket, and hides controls the user
   may not use. The server still enforces every permission.
3. The login answer also holds the user's layout. `layout.js` moves the cards before the first
   screen is shown.
4. `history` and `current` messages update `shadcnUi.state`. Only the cards in sight are drawn.
5. During a job, the total height is read once per file from OctoPrint's file analysis.

## Files

| Path                          | Purpose                                                       |
| ----------------------------- | ------------------------------------------------------------- |
| `__init__.py`                 | Plugin class: selection, rendering, cookie, settings, updates |
| `print_log.py`                | Log of finished prints, free of OctoPrint imports             |
| `print_photos.py`             | Pictures of finished prints, free of OctoPrint imports        |
| `ui_selection.py`             | Selection rules, free of OctoPrint imports                    |
| `templates/*_index.jinja2`    | The mobile page                                               |
| `templates/*_navbar.jinja2`   | Switch button in the standard interface                       |
| `templates/*_settings.jinja2` | Settings page in the standard interface                       |
| `static/js/util.js`           | Shared state, dialogs, permissions, formatting                |
| `static/js/app.js`            | Navigation, socket, status, control, temperatures, more       |
| `static/js/layout.js`         | Places of the cards, and the dialog to change them            |
| `static/js/files.js`          | File browser                                                  |
| `static/js/history.js`        | Print history below the files                                 |
| `static/js/plugins.js`        | Plugin installation from a file through Plugin Manager        |
| `static/js/settings.js`       | Z offset                                                      |
| `static/js/feed.js`           | Speed and flow in percent                                     |
| `static/js/power.js`          | Printer power through the TPLinkSmartplug plugin              |
| `static/js/updates.js`        | Update notice and installation through Software Update        |
| `static/js/changelog.js`      | Shows the changelog in a drawer                               |
| `static/js/webcam.js`         | Video streams                                                 |
| `static/js/chart.js`          | Temperature chart                                             |
| `static/js/gcode.js`          | G-code viewer around the bundled engine                       |
| `static/CHANGELOG.md`         | Changelog, kept here so that it is installed with the plugin  |
| `static/css/app.css`          | Layout; the Basecoat bundle has no Tailwind utilities         |

Paths are relative to `octoprint_shadcn/`.

## Design decisions

- **Bundled assets.** Basecoat and Cairo ship as prebuilt files instead of being loaded
  from a CDN, because phones on a printer-only network have no internet access.
- **One video element.** It moves between the "Video" and "Pinned video" cards, so switching
  keeps the stream open instead of starting a second one. Other screens close it after the
  configured timeout. WebKit does not release MJPEG connections, so there it stays open.
- **Screens side by side.** Windows from 900 by 600 pixels show two screens, from 1280 pixels
  width three. A choice in the settings replaces these widths, as long as every screen keeps 320
  pixels. `shadcnUi.state.views` names the screens in sight; the others stay idle. The
  video goes to the leftmost of them that has a place for it.
- **Movable cards.** A direct child of a screen or of the settings dialog with `data-block` can be
  moved to any of them. The page as delivered is the standard layout. A saved layout only lists card
  names per place in OctoPrint's user settings, under `shadcnUiLayout`. Unknown names are ignored, and
  new cards appear next to their standard neighbour, so old layouts survive updates. Permissions are
  attached to cards, and a screen without a permitted card is hidden. The G-code screen, the update
  notice and the version line stay in place.
- **Cards in several places.** Each card exists once, with unique element IDs, one state and one set
  of requests. `layout.arrange()` moves it to the open settings or the leftmost screen in sight that
  lists it. Video, G-code preview and the settings button (`data-screens-only`) cannot go into the
  settings.
- **One G-code viewer.** The engine supports a single canvas, so the viewer card moves between
  the G-code screen and the preview expander. The G-code screen wins when both are in sight. Collapsed, it neither loads nor
  draws, and collapsing it abandons a file that is still being read.
- **Reused G-code engine.** Parsing and drawing come from OctoPrint's own GCode Viewer
  plugin, so both interfaces show the same picture. Its scripts load when the viewer is
  first opened. The engine only handles the mouse, so `gcode.js` translates touches into the
  mouse events it expects. This relies on internals that OctoPrint may change.
- **Z offset through the terminal.** The page sends `M851` and finds the answer in the terminal
  lines of the push socket, so no code runs on the server for it. A new value is only stored with
  `M500` after the printer has reported it back. During a print the page sends the difference with
  `M290` instead. The browser remembers that offset as temporary until it is stored, or until the
  printer reports another one. It also remembers the last step until the printer reports its result.
  Without that, the card stays locked for the rest of the print, because steps are relative and add up.
- **Speed and flow through the terminal.** `feed.js` sends `M220` and `M221` and reads the answers the
  same way. OctoPrint does not hand out these values. They are read when the card comes into sight,
  not polled, to keep the serial line free during a print.
- **Smart plugs through another plugin.** Accounts, protocols and firmware differences of the plugs
  stay in TPLinkSmartplug. The page only calls its API. That API does not check for a running
  print or a hot hotend, so the page does.
- **Own print log.** OctoPrint keeps past prints with each file, only hands out the last one, and
  forgets them with the file. The plugin therefore logs the end of every print in a SQLite database
  in its data folder. Its version field marks that the older prints have been taken over.
- **Pictures of prints.** OctoPrint's camera interface takes them in a thread, so a slow camera does
  not hold up other events. They are stored as the camera sends them. The log keeps the camera's
  flips and rotation of that moment, and the page applies them, so no image library is needed.
- **Pinned API version.** Requests ask for the 2.0.0 API format, which has the connector
  based connection API.
- **Pausing unlocks movement.** This matches the standard interface. Turning the motors off
  stays locked until the job ends, because it would lose the print position.
