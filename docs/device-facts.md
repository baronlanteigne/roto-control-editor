# ROTO-CONTROL: device facts

What the Serial API spec (v1.3) doesn't say, or says otherwise. Measured on one ROTO-CONTROL, firmware 4.0.0 (`f4aa959`), on Windows 11, in December 2026. The editor is built on these.

- USB `2E8A:F010` shows two serial ports. Only the first (interface 0) answers the API; the other never reads. **Send the other port nothing but one probe.** (Sending ~340 bytes to it hung, then crashed, the program that did.)
- 115200 8N1, DTR + RTS on.
- Requests: `5A <type> <sub> <len MSB> <len LSB> <data>`. Replies: `A5 <RC> …` with **no length field**, so the editor must know each reply's length. RC ≠ `00` → the reply is only `A5 RC`.
- Roto's own messages start `5A` and do carry a length.
- One request in flight at a time, 500 ms timeout. After one timeout, drop the queue.

| command | bytes | reply |
|---|---|---|
| GET FW | `5A 01 01 00 00` | 12 B: `A5 00 maj min patch` + 7-char git hash |
| GET MODE | `5A 01 02 00 00` | 4 B: `A5 RC AM PI` |
| SET MODE | `5A 01 03 00 02 AM PI` | 2 B · AM 00 MIDI, 01 PLUGIN, 02 MIX, 03 RAW CONTROL · PI 00/08/10/18 = page 1–4 |
| START CONFIG UPDATE | `5A 01 04 00 00` | 2 B |
| END CONFIG UPDATE | `5A 01 05 00 00` | 2 B · refreshes Roto if the current setup changed |
| GET CURRENT SETUP | `5A 02 01 00 00` | 16 B: `A5 RC SI name:13` |
| GET SETUP | `5A 02 02 00 01 SI` | 16 B |
| SET SETUP | `5A 02 03 00 01 SI` | 2 B |
| SET SETUP NAME | `5A 02 04 00 0E SI name:13` | 2 B · inside a config session |
| GET KNOB CONFIG | `5A 02 05 00 02 SI CI` | 239 B (spec says length `0001`: wrong, it's `0002`) |
| GET SWITCH CONFIG | `5A 02 06 00 02 SI CI` | 239 B |
| SET KNOB CONFIG | `5A 02 07 <0x1D + HS×13> …` | 2 B · inside a config session |
| SET SWITCH CONFIG | `5A 02 08 <0x1D + HS×13> …` | 2 B · inside a config session |
| CLEAR CONTROL CONFIG | `5A 02 09 00 03 SI CT CI` | 2 B · CT 00 knob, 01 switch |
| CLEAR MIDI SETUP | `5A 02 0A 00 01 SI` | 2 B |
| from Roto | SET SETUP and SET MODE (both measured), MIDI CONTROL LEARNED (`02 0B`) | the editor follows the setup and the page Roto shows |

Measured on the device (2026-12-16):

- GET KNOB / SWITCH CONFIG of a used control: **239 B**, and it decodes to exactly what ROTO-SETUP's backup file holds (values and key order).
- Error codes: **`FD`** = that control isn't set (an unused control, or any control of an empty setup) · **`FB`** = bad index (setup 65). The editor reads `FD` as "unused" and treats any other code as an error.
- Setups 33–64 exist: GET SETUP `3F` answers `SETUP 64`.
- Messages from Roto: after a GET FW, each setup picked with SEL arrived as `5A 02 03 00 01 SI` (5 of them, setups 2, 17, 18, 41, 1). Nothing arrived on two earlier listens that sent no request first, and nothing ever arrives on the second port. **Page changes send SET MODE** `5A 01 03 00 02 AM PI` (PI = page << 3), and GET MODE follows them: measured 2026-12-17 with the arrows in the setup view (MIDI mode, fw 4.0.0), pages 1→2→3→4→3→2→1, one message per change. SET MODE from the host (page 2, then 1) answers `A5 00` and GET MODE follows; Roto sends no message back for it. Earlier listens that sent no GET FW first got nothing, and every message from Roto so far came after a GET FW: the editor always sends one first.

Files (2026-12-17, Brave): a setup with all 64 controls in use, read and saved, is **byte for byte** the file of ROTO-SETUP's Export All. The second port answers nothing, and the page says to pick the other one. Roto's own messages come through Web Serial too: the page's bold setup follows SEL on Roto (SET SETUP).

Measured on the device (2026-12-17), after the check page failed in Brave with `"get setup 40" refused (code FB)`:

- **Roto misreads a request whose 5-byte header arrives in two USB writes.** GET SETUP 40 split after byte 1 or 2 → `FB`; after 3 → the answer for setup 64; after 4 → the answer for setup 1. Split after the header it's fine (GET SETUP after 5, GET KNOB after 5 or 6), whatever the pause. Roto drops the rest of a misread request and the next one works.
- Zero bytes between requests are ignored (no reply), alone or right before a request.
- **Chrome's Web Serial writes through a ring of `bufferSize` bytes (default 255)**, and a write that crosses the ring's end goes out as two writes. The page's "get setup 40" started at byte 254 (GET FW ×2, GET MODE, GET CURRENT SETUP, then 39 × GET SETUP), so Roto got `5A`, then the rest. The same sequence from PowerShell (no ring) reads all 64 names fine.
- So the Web Serial transport opens with `bufferSize` 255 and, when fewer than 5 bytes are left before the ring's end, sends that many zeros first. A split SET header could change another setup, which the padding rules out.

Measured on the device (2026-12-18, on empty setup 64, cleared afterwards):

- **A SET split after its header is fine**: SET KNOB split after byte 5, inside the fixed fields (13) or inside a step name (39), 20 ms pause, each read back byte for byte. So the header-only padding is enough.
- 241 zero bytes, then GET FW: answered. (Whole-frame padding would work too; not needed.)
- **A control with step names takes 0.6–0.9 s to SET or CLEAR** (knob 2 / 4 / 16 names: 720–790 ms; button 3 names: 576 ms; CLEAR of a stepped knob up to 912 ms), whatever the number of names. A plain control: ~60 ms. So config writes (SET KNOB / SWITCH, CLEAR CONTROL, CLEAR MIDI SETUP) get a 2 s timeout; every other request keeps 500 ms.
- Config writes work in MIDI mode. **SET MODE PLUGIN from the host answers `A5 00` but Roto stays in MIDI mode** (GET MODE still `00`), with no DAW running. So a write in PLUGIN mode couldn't be tried; it only happens with a DAW session open.

Roto's MIDI output through Web MIDI (2026-12-19, Windows, `tools/midi-check.html`):

- One input, `Roto-Control`. It opened and worked with another program using it too.
- A fine CC sends MSB, then LSB (CC + 32) within ~1 ms, every ~10 ms while it turns. A knob with steps sends one pair per step. A button sends its value when pressed and the other when released; a note button sends note on / note off.
- Every burst in the log is one control, so picking a setup or a page doesn't seem to send values by itself. (Read from the log: the steps weren't marked in it.)
- NRPN knobs and program-change buttons aren't in that log, but turn to select found them on the device (hardware test, same day).

Colours on Roto (2026-12-19, by eye, colour 14 on setup 64):

- A button's LED is as bright for its off colour as for its on colour, so one LED table does for both.
- A knob's and a button's part of the same screen show a colour alike, so one screen table does for both.
- Changing a knob's colour 5 times, with the knob turned to the middle: it didn't move, and the screen didn't flicker.
- All 83 matched by eye (the table in `src/looks-default.js`): most look darker on the screens than in the spec, the middle tones most. The LEDs stay close to it, except that yellows look orange and cyans bluer.

Export All (2026-12-19) reads all 64 setups in about 10 s: one request at a time, so it's Roto's pace, not the computer's. An exported file imports in ROTO-SETUP.

**Step names leak between setups** (2026-12-19, fw 4.0.0, all 64 setups read before, between and after; one SET SWITCH sent from a script, not the editor):

- Setup 64 was empty. Button 1 written there with 2 steps named `zq one`, `zq two`: setup 1's button 1 (2 steps, no names until then) got the same two names. Nothing else changed.
- CLEAR of setup 64's button 1: setup 1's button 1 kept them.
- Second test, same day. SET setup 1's button 1 back with blank names: nothing else changed, all 64 setups equal the reading from before the first test. So a blank SET repairs a control that should have no names.
- Then setup 1's button 1 with names of one space each, and the named button on setup 64 again: button 1 kept its spaces, but setup 1's **button 2, which had names** (themselves leaked earlier), got `zq one, zq two`. So it isn't only controls without names that are hit.
- Clean-up, same day: blank SET of setup 1's button 4 also blanked **setup 2's button 3**, which had the same leaked names. The same SET on setup 1's buttons 1, 2 and 3 changed nothing else, though a button of setup 4 has the same names as button 3 had. So equal names don't have to share a record, but controls can.
- Guess that fits all of it: Roto keeps the names in records that several controls can point to. A named SET takes the first record it counts as free, even if another control still points to it; a blank SET empties the record for every control that points to it; CLEAR leaves the content. That would also be how names disappeared (setups 2, 3 and 8), though which write did it isn't known.
- Any write of a control with named steps can do this, so probably ROTO-SETUP's too: files it saved in April 2026 show the same sign.

So the editor has a **step-name guard** (`Editor.stepGuard`, on at every start, a switch in the top bar): on Roto it doesn't write, clear or preview a control that has steps or would get them, named or not. An edit that includes one is refused whole; Undo too, its step stays. Files are edited freely. What is unsent when the guard comes on is held back and marked. Tried on the device (2026-12-19): a setup without steps written to empty setup 64, several controls edited, colours tried, two controls cleared, all undone; all 64 setups read the same before and after.

Names are 12 bytes of UTF-8 + NUL (13 bytes): `é` takes 2, as ROTO-SETUP sends it. Setups are 0-based on the wire and 1-based in names ("SETUP 01").
