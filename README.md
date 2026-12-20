# Roto-Control Editor

An unofficial editor for the MIDI setups of the Melbourne Instruments ROTO-CONTROL, in the browser.

[![The editor, with the Demo's setups](docs/editor.png)](https://baronlanteigne.github.io/roto-control-editor/?demo)

**[Open the editor](https://baronlanteigne.github.io/roto-control-editor/)** · **[Try the Demo](https://baronlanteigne.github.io/roto-control-editor/?demo)** (no device needed) · GPL-3.0

Not made by or affiliated with Melbourne Instruments. ROTO-CONTROL and ROTO-SETUP are their names.

## Before you start

- **Back up first**: connect, then **Export All**. Every edit is saved on your ROTO-CONTROL right away.
- **Step names**: on firmware 4.0.0, writing a control that has steps can change step names in *other* setups. The fault is on the device, so other programs can probably cause it too ([what was measured](docs/device-facts.md)). So the editor doesn't write or clear controls with steps on the device, unless you turn off **Step-name guard**. In files you can edit them freely.
- Tried on one ROTO-CONTROL, firmware 4.0.0, with Brave on Windows.

## What it does

- **All 4 pages at once**, each knob with its button
- **Several controls at once**: Ctrl / Shift+click, then edit what they share; copy, cut and paste, also between setups
- **Distribute**: CCs, NRPN addresses, notes, programs or channels in a row
- **One channel** for a whole setup
- **Undo and redo**, on the device too
- **Colours as they look on the device**: matched by eye for its screens and LEDs, and you can match your own
- **Fewer colours**: a palette of the 28 that look most different on the device, instead of all 83
- **Colour schemes**: gradients, harmonies and palettes
- **Turn to select**: turn a knob or press a button to select it
- The editor and the device follow each other's setup and page
- Opens and saves ROTO-SETUP's `.json` files; **Export All** makes one `.zip`

Not yet: PLUGIN setups.

## Use it

1. Use Chrome, Edge or Brave on a computer. Firefox hasn't been tried with the device, so don't connect there. Safari and phones can't connect. The Demo needs no device.
2. Plug the ROTO-CONTROL in by USB. Quit ROTO-SETUP, and anything else that holds its serial port.
3. **Connect**, and pick the ROTO-CONTROL. It shows up as two ports: if one doesn't answer, Connect again and pick the other.

Keys: arrows · Ctrl+A · Esc · Ctrl+C / X / V · Del · Ctrl+Z / Ctrl+Shift+Z

Everything stays in your browser: nothing is sent to a server. Files you open are kept there until you close them.

## Develop

Plain JavaScript modules: no build, no dependencies.

- `npm test` (Node 22 or later)
- `npm run serve` (Python 3), then http://localhost:8790
- `check.html` reads setups and writes nothing; `tools/roto-snapshot.ps1` and `tools/compare-snapshots.mjs` show what changed on the device

[Device facts](docs/device-facts.md) · [Licence](LICENSE) · [Notices](NOTICE)
