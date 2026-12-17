# Guides

## Movie night (two headsets, same sound)
1. Pair both headsets with the PC. 2. Open EchoAura, enable both, source = All PC sound.
3. Press Auto-align delay. 4. Start broadcast. Adjust each volume independently.

## Study split (different app per device)
Enable two devices; set one source to your lecture/browser app and the other to Spotify. Start broadcast.

## Party speakers
Enable all speakers, choose the Stable buffer profile, auto-align, start. If three or more are Bluetooth on one radio, add a USB Bluetooth dongle.

## Fixing echo
The faster device needs more delay. Use Auto-align, then nudge delay sliders by ear with a click track. Sync spread under 30 ms sounds together.

## Linux notes
EchoAura creates a PipeWire/PulseAudio combine sink named `echoaura_broadcast` with latency compensation and makes it default while broadcasting; stopping unloads it.

## Windows notes
No driver or admin rights. Process loopback (per-app capture) needs Windows 10 2004 or newer.
