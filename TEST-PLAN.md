# Test plan

Manual steps to check a version of the plugin on a real printer. They assume that the version to test
is already installed and that OctoPrint has been restarted since.

- The parts follow the state of the printer. Do them in this order, so that it only changes when needed.
- **★** marks the most important steps.
- Use a phone, except for "On the PC". Safari on an iPhone differs most from other browsers.
- Skip the steps whose plugin, camera or firmware you do not have. See [Areas](#areas).

Some steps heat, move or adjust the printer. Stay next to it.

## 1. At the start

The printer is on, connected and idle.

- [ ] **SET-1** ★ Write down the Z offset, if the printer has a bed probe: `______ mm`
- [ ] **SET-2** ★ The More screen shows the version to test. A test build has a **Test** badge.
- [ ] **GEN-1** ★ Open the page. It loads without an error message, and every screen in the bottom
      bar opens: Status, Temps, Control, G-code, Files, More.
- [ ] **GEN-2** ★ Temperatures and the state next to the printer's name update by themselves.

## 2. While disconnected

Tap **Disconnect** under **More > Printer connection** first. The values in FEED-1 and ZOF-1 fill in
once the printer is connected again, at the end of this part.

- [ ] **FEED-1** With the printer disconnected, the card asks you to connect it, and its buttons are
      off. After connecting, both values fill in.
- [ ] **ZOF-1** With the printer disconnected, the card asks you to connect it, and its buttons are
      off. After connecting, it shows the offset.

### Smart plug

- [ ] **PWR-3** ★ With a cold hotend, disconnect the printer and tap **Turn off**. The page asks
      first, and then the printer is off.
- [ ] **PWR-4** **Turn on** turns the printer on. Switching the plug elsewhere also shows in the
      card.

### Connect again

Disconnect again between these steps. Leave the printer connected at the end.

- [ ] **CON-2** While disconnected, port, baud rate and other choices show. Change one, connect and
      reload. OctoPrint has kept it. Change it back.
- [ ] **CON-1** ★ **Disconnect** and **Connect** work, and the state follows.
- [ ] **STA-1** With the printer disconnected, the card says so. **Connect printer** connects right
      away.

## 3. While idle

Keep the bed clear. Stay near the printer while a heater is on.

### Z offset

Finish with the original value.

- [ ] **ZOF-2** ★ Tap `+0.01`, then **Save**. The dialog says "farther from the bed". Confirm. The
      card says "Saved. It applies the next time the printer homes."
- [ ] **ZOF-3** ★ Tap `−0.01`, then **Save**. The button in the dialog is red, and the text says
      "closer to the bed". Confirm. The original value is back.
- [ ] **ZOF-4** Tap `+0.01`, close the settings and open them again. The change is gone.

### Movement

- [ ] **CTL-1** ★ The home buttons home X and Y, and Z.
- [ ] **CTL-2** ★ Every arrow moves its axis in the right direction, by the chosen distance. Try 10
      mm on each axis.
- [ ] **CTL-5** Set the fan to 50% and tap **Set fan**, then **Fan off**. The fan follows.

### Heaters

In TMP-4, do CTL-3 before **All off**. Do PWR-2 right after it, while the nozzle is still hot.

- [ ] **TMP-1** ★ The Heaters card says that you can tap a heater. Tap the bed, enter 40 and tap
      **Set target**. The bed heats, and the row shows the target.
- [ ] **TMP-3** In the same dialog, a tap on a preset only fills in the target. Nothing heats before
      **Set target**.
- [ ] **TMP-2** ★ Tap the bed again and tap **Turn off**. The target is gone.
- [ ] **TMP-4** A card preset sets hotend and bed together. **All off** turns both off.
- [ ] **CTL-3** With a hot nozzle, **Extrude** and **Retract** move 5 mm of filament.
- [ ] **PWR-2** ★ With a hotend above 50 °C, the Printer power card warns that it is hot. Tap
      **Disconnect**, then **Turn off**. The question names the temperature and the time. Tap **Go
      back**. The power stays on. Connect again.

### Restart OctoPrint

One restart for both steps.

- [ ] **SYS-1** **System > Restart OctoPrint** asks first and then restarts it. The page may ask for
      your password.
- [ ] **GEN-4** Restart OctoPrint. "Lost connection to OctoPrint" shows, and the page comes back by
      itself.

### Motors

Last, because the printer has to home again after this.

- [ ] **CTL-4** **Motors off** releases the axes, so that they can be moved by hand.

### Get the print ready

- [ ] **FIL-1** ★ Upload a G-code file. The progress shows, and the file appears in the list.
- [ ] **FIL-6** **Load without printing** selects the file and opens the Status screen. The printer
      does not start.
- [ ] **STA-2** With a file loaded, the card says "Ready to print". **Choose a file** opens the
      Files screen.

## 4. While printing

Use a small print of about 30 minutes. STA-3 starts it. Wait for a few layers before the Z offset.
Use waiting time for part 7.

### Start

- [ ] **STA-3** ★ **Print** starts the loaded file.

### Look only

- [ ] **STA-4** ★ Percent, elapsed and remaining time, finish time, height and file size show and
      change. The height has the form "current / total mm", and the file "1.2 MB / 3.4 MB".
      The state at the top of every screen shows the same percentage, also while paused.
- [ ] **CTL-6** ★ Move and Extruder shrink to their title with "Locked while printing". **Motors
      off** is hidden, and the fan buttons stay.
- [ ] **FIL-8** ★ During a print, **Print** and **Load without printing** are off.
- [ ] **PWR-1** ★ **Turn off** and **Disconnect** are off during a print.
- [ ] **PLG-1** ★ During a print, **Choose zip** is off, and the card says to install after the
      print.
- [ ] **GCV-2** ★ **Follow the print** is on, and the drawing grows with the print.
- [ ] **VID-3** Full screen shows the picture with name, percent, times, height and temperatures.
      The same button leaves it.

### Warnings

Always **Go back**.

- [ ] **STA-6** Tap **Cancel**, then **Go back**. The print goes on.
- [ ] **CON-3** Tap **Disconnect**. The page warns that this may ruin the print. Tap **Go back**.
      The print goes on.
- [ ] **TMP-6** ★ Tap **All off**, then **Go back** in the warning. The warning names the
      temperatures, and nothing changes. The same goes for a preset with other temperatures.
- [ ] **TMP-7** ★ Tap the bed and tap **Turn off**, then **Go back** in the warning. Nothing
      changes. Then set the bed 1° higher and back. This works without a warning.

### Speed and flow

- [ ] **FEED-2** ★ Speed: tap `+1` three times quickly. The terminal shows one `M220 S103`, and the
      card stays at 103%.
- [ ] **FEED-3** ★ Tap **Reset to 100%**. The card shows 100%, and the reset button is off.
- [ ] **FEED-4** Repeat the last two steps for Flow. The command is `M221`.
- [ ] **FEED-5** Change the speed on the printer itself. Leave the Control screen and return. The
      card shows the new value. Reset it.

### Z offset

Finish with the original value.

Some firmware moves the nozzle in ZOF-6 without reporting the new value. The card must then lock
until the print ends and show the command that moves the nozzle back. In that case, send this
command once and skip ZOF-7 to ZOF-10.

- [ ] **ZOF-5** ★ Tap `+0.01`. The button reads **Apply**. Tap it, then tap **Go back** in the
      warning. The terminal shows no `M290`.
- [ ] **ZOF-6** ★ Tap **Apply** again and confirm. The terminal shows one `M290 Z0.01`. The card
      shows the new value, says that it lasts until the printer is turned off, and names the old
      value. It is not locked.
- [ ] **ZOF-7** ★ Reload the page. The offset is still marked as not saved.
- [ ] **ZOF-8** ★ Apply `−0.01`. The original value is back, and the mark is gone.
- [ ] **ZOF-9** ★ Apply `+0.01`, then tap **Save** and confirm. The card says "Saved." Watch whether
      the nozzle stops and whether it leaves a mark.
- [ ] **ZOF-10** ★ Apply `−0.01` and save again, so that the original value is stored.

### Terminal

- [ ] **TRM-1** The command field is above the output, and the newest line is on top.
- [ ] **TRM-2** ★ Tap the command field. The keyboard does not cover it, and the title stays below
      the status bar of the phone.
- [ ] **TRM-3** ★ Send `m851` in small letters. It goes out as `M851`, and the answer shows.
- [ ] **TRM-4** Scroll down in the output. The lines that you are reading stay in place.
- [ ] **TRM-5** ★ Turn on **Pause**. The output stops. Send `M851`. Pause turns itself off, and the
      answer shows.
- [ ] **TRM-6** **Hide routine messages** hides the temperature lines. Turned off, they show.
- [ ] **TRM-7** Turn on **Hide ok**. Plain `ok` lines disappear. Lines with a value stay, such as
      `ok T:210.0`. Reload the page. The switch is still on.
- [ ] **TRM-11** Turn on **Hide sent**. Lines with `>>>` or `Send:` disappear, and the answers stay.
      Reload the page. The switch is still on. Turn it off again.
- [ ] **TRM-8** ★ Keep the page open for 15 seconds, tap **Copy last 15 seconds** and paste into
      Notes. The oldest line is first, and hidden lines are missing.
- [ ] **TRM-9** Turn on **Pause**, wait 20 seconds and copy. You get the lines from before the
      pause.
- [ ] **TRM-10** **Copy last 15 seconds** and **Close** fit side by side and are readable.

### Pause once for both steps

- [ ] **STA-5** ★ **Pause** pauses the print, and **Resume** continues it.
- [ ] **CTL-7** ★ Pause the print. The cards return, and **Motors off** is visible but off. Resume.
      The cards shrink again.

### Shortly before the end

- [ ] **ZOF-11** ★ Shortly before the end of a print, tap `+0.01` without applying it. When the
      print ends, the change is gone, and the button reads **Save**.

## 5. When the print has ended

- [ ] **STA-8** When a print is done, the message "Print finished" shows on an open page.
- [ ] **CTL-8** ★ After the print, both cards and **Motors off** are back and work.
- [ ] **HIS-1** ★ A finished print is at the top as **Done**, with its print time and the date.
- [ ] **HIS-3** ★ The print has a picture. A tap shows it large and upright. **Take a picture when a
      print ends** is on without you having changed it.
- [ ] **ZOF-12** ★ Restart the printer, reconnect and read the offset. It shows the original value
      without the note that it is not saved.

## 6. Two short prints

Cancel both soon after their start. The setting for pictures is in the standard interface under
**Settings > Shadcn UI**.

### First print

With the pictures turned off.

- [ ] **HIS-4** ★ Turn the setting off and save. End another print. It is listed without a picture,
      and older pictures are still there.
- [ ] **FIL-7** ★ **Print** in the file dialog starts the print.
- [ ] **STA-7** ★ Tap **Cancel** and confirm. The print stops. Use a print that you do not need.
- [ ] **HIS-2** A cancelled print is listed as **Cancelled**.

### Second print

With the pictures turned on again.

- [ ] **HIS-5** ★ Turn the setting on again and save. End another print. It has a picture.

## 7. At any time

These do not depend on the printer. Most of them fit into the waiting time of part 4.

### Screens

- [ ] **GEN-3** Lock the phone for a minute and unlock it. The values are current again within a few
      seconds.
- [ ] **GEN-5** Hold the phone sideways. The page asks you to turn it. Upright again, the same
      screen shows, and an open dialog is still open. The full-screen video works both ways. A
      tablet shows the page in both directions.
- [ ] **GEN-6** Look at every screen in the light and the dark theme. All texts and buttons are
      readable.
- [ ] **STA-9** A tap on the temperatures opens the heaters on the Temps screen.
- [ ] **TMP-5** The history chart grows, targets are dashed, and touching it shows the values at
      that time.

### Video

- [ ] **VID-1** ★ The video plays on the Status screen. On the Control screen it stays in place
      while you scroll.
- [ ] **VID-2** The reload button starts the video again.
- [ ] **VID-4** Leave Safari for a minute and return. The video is not frozen.
- [ ] **VID-5** With several cameras, the menu changes the camera. The choice is kept after a
      reload.

### G-code viewer

Needs a loaded file.

- [ ] **GCV-1** Open the viewer on the Status screen. It draws the loaded file, and only the print
      job card names it.
- [ ] **GCV-3** Both sliders, **Previous** and **Next** change the drawing and turn **Follow the
      print** off.
- [ ] **GCV-4** One finger moves the drawing, and two fingers zoom. **Reset view** brings it back.
- [ ] **GCV-5** Change a view option. The drawing follows, and the option is kept after a reload.
- [ ] **GCV-6** A file above the size limit loads only after a tap on **Show anyway**.

### Files and history

- [ ] **FIL-2** Upload the same file again. The page asks before it replaces the file.
- [ ] **FIL-3** Upload a file of another type, such as a picture. It is refused.
- [ ] **FIL-4** Search and all three sort orders work. **More** shows further files. The sort order
      is kept after a reload.
- [ ] **FIL-5** Open a folder and go back up.
- [ ] **FIL-9** **Download** saves the file on the device.
- [ ] **FIL-10** **Delete** asks first and then removes the file.
- [ ] **HIS-6** **More** shows older prints. A print stays in the list after its file was deleted.

### Appearance and layout

- [ ] **LAY-1** The themes Auto, Light and Dark work. The choice is kept after a reload.
- [ ] **LAY-2** In **Change layout**, move a card up and save. The order changes, and it is the same
      on another device after a reload.
- [ ] **LAY-3** Show a card in a second place, then remove it there again.
- [ ] **LAY-4** Move every card away from one screen. The screen disappears from the bottom bar.
- [ ] **LAY-5** With your own saved layout, cards that are new in this version show up next to their
      usual neighbour.
- [ ] **LAY-6** **Back to the standard layout** and **Save** restore the original order.

### Login and changelog

- [ ] **SYS-5** ★ **Changelog** opens and starts with the new version, with all its entries. The
      version next to it is right.
- [ ] **SYS-2** Log out. The page no longer offers what guests may not do. Log in again.
- [ ] **SYS-3** ★ **Switch to standard interface** works, and so does **Mobile interface** in its
      navigation bar. The device keeps its choice after a reload.
- [ ] **SYS-4** In a private window without an earlier choice, a phone gets the mobile interface and
      a PC the standard one. This is the default setting.

## 8. On the PC

Use a desktop browser other than Safari.

- [ ] **PC-1** In a wide window, two or three screens show side by side. The arrows, the bottom bar
      and the trackpad move them.
- [ ] **PC-2** **Screens side by side** in the settings changes their number. A narrow window shows
      one.
- [ ] **PC-3** **Copy last 15 seconds** in the terminal works.

## Areas

The letters of a step name its area. When only some of the code has changed, the steps of the other
areas can be skipped. A change in `util.js`, `__init__.py`, `app.css` or the page template can affect any
area.

| Steps | Area                     | Code                                                       | Needs                                    |
| ----- | ------------------------ | ---------------------------------------------------------- | ---------------------------------------- |
| GEN   | Start and general        | app.js, util.js, page template, styles                     |                                          |
| STA   | Status                   | app.js                                                     |                                          |
| VID   | Live video               | webcam.js                                                  | Camera                                   |
| TMP   | Temperatures             | app.js, chart.js                                           |                                          |
| CTL   | Control                  | app.js, page template                                      |                                          |
| FEED  | Feed modifiers           | feed.js                                                    | Marlin firmware                          |
| ZOF   | Z offset                 | settings.js                                                | Marlin firmware, bed probe               |
| GCV   | G-code viewer            | gcode.js                                                   | GCode Viewer plugin                      |
| FIL   | Files                    | files.js                                                   |                                          |
| HIS   | Print history            | history.js, print_log.py, print_photos.py, \_\_init\_\_.py | Pictures: camera with a snapshot address |
| CON   | Printer connection       | app.js                                                     |                                          |
| PWR   | Printer power            | power.js                                                   | TPLinkSmartplug plugin                   |
| TRM   | Terminal                 | app.js                                                     |                                          |
| LAY   | Appearance and layout    | layout.js, app.js                                          | Layout: login                            |
| SYS   | System, login, changelog | app.js, changelog.js, ui_selection.py                      |                                          |
| PLG   | Plugin installation      | plugins.js                                                 |                                          |
| PC    | On the PC                | app.js, styles                                             |                                          |

## Reporting a failure

Open an [issue](https://github.com/danricho/OctoPrint-Shadcn/issues) with the number of the step, the
version, the printer and its firmware, and the browser. For the printer's answers, add the lines from
**Copy last 15 seconds** in the terminal.
