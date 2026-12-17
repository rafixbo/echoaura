<p align="center"><img src="assets/banner.png" alt="EchoAura banner" width="100%"></p>

# EchoAura

**One PC. Every headset. Same sound, in sync.**

EchoAura is a free, open-source desktop app that broadcasts your PC audio to many Bluetooth devices at once — smoothly, with per-device volume and delay sync. Send the same movie to two headsets, a lecture to one ear and Spotify to another, or every speaker in the room together. Material 3 UI, dark and light, no kernel driver, no account, no telemetry.

[![CI](https://github.com/rafixbo/echoaura/actions/workflows/ci.yml/badge.svg)](https://github.com/rafixbo/echoaura/actions/workflows/ci.yml)
[![Release](https://github.com/rafixbo/echoaura/actions/workflows/release.yml/badge.svg)](https://github.com/rafixbo/echoaura/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Live demo (labelled simulation):** https://rafixbo.github.io/echoaura/
**Download:** https://github.com/rafixbo/echoaura/releases/latest

<p align="center"><img src="assets/screenshot-demo.png" alt="EchoAura demo render" width="820"></p>
<p align="center"><em>Demo render of the Material 3 interface. The desktop app controls real devices.</em></p>

## Why EchoAura
Windows and macOS play to one output at a time. VoiceMeeter needs a virtual driver and a manual; EarTrumpet cannot broadcast; PipeWire combine-sink is terminal-only. EchoAura is the simple, beautiful, driver-free answer — built for movie nights, study splits and party speakers.

## Features
| | |
|---|---|
| Multi-Bluetooth broadcast | Global PC sound to every enabled headset/speaker at once |
| Per-device source | Each device: all PC sound **or** one app (lecture here, music there) |
| Per-device volume + mute | Independent level for every listener, plus master volume |
| Delay compensation | Per-device delay slider + auto-align to the slowest device |
| Sync quality meter | Live sync spread in ms with plain-language quality |
| Buffer profiles | Latency / Balanced / Stable for Bluetooth stability |
| Scenes | Movie Night, Study Split, Party Speakers, Late Night |
| Presets | Save, export and import routing presets as JSON |
| Reconnect handling | Devices that return rejoin with remembered settings |
| Radio warning | Honest warning at 3+ Bluetooth streams on one radio |
| Material 3 UI | M3 tokens, dynamic color, elevation, shape, motion, dark/light |
| Level meters | Per-device animated meters while broadcasting |
| Tray control | Start/stop from the system tray |
| Remembered state | Per-device volume/source/delay restored next launch |
| Cross-platform | Windows, Linux (PipeWire/PulseAudio), macOS guidance |
| Private | Local only, no telemetry, no account |

## Install
Download from [Releases](https://github.com/rafixbo/echoaura/releases/latest):
- **Windows:** `EchoAura-Setup-1.0.0.exe` (or portable exe)
- **Linux:** `EchoAura-1.0.0.AppImage` or `.deb` (needs PipeWire/PulseAudio + `pactl`)
- **macOS:** `.dmg` (broadcast via a Multi-Output Device — see FAQ)

From source:
```bash
git clone https://github.com/rafixbo/echoaura.git
cd echoaura
npm install
npm start        # desktop app
npm run demo     # simulation UI at http://localhost:4173
npm test         # 78 unit tests
```

## How it works
- **Windows:** WASAPI loopback captures the PC mix (or one process, Windows 10 2004+), then fan-out renders to each endpoint with its own gain and delay line. No driver, no admin.
- **Linux:** PipeWire/PulseAudio `module-combine-sink` with latency compensation; per-app routing via sink-input moves; per-sink volume/mute via `pactl`.
- **Sync:** Bluetooth devices buffer 120–250 ms differently. EchoAura delays faster devices to match the slowest and nudges resampling (ppm) to absorb clock drift.
- **Tabs:** Chromium tabs with active audio can often be separated by process; Firefox mixes tabs, so route the whole browser. The UI states this honestly.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/RESEARCH.md](docs/RESEARCH.md) and [docs/GUIDES.md](docs/GUIDES.md).

## FAQ
**How many Bluetooth devices at once?** Two A2DP streams per radio is reliable; three can stutter; four usually drops. Add a cheap USB Bluetooth dongle for more — EchoAura treats it as another output.

**Will there be echo?** Auto-align matches delays; sync spread under 30 ms sounds together. Nudge sliders by ear for your exact headsets.

**Different tab per headset?** Where the browser exposes separable tab audio processes (Chromium), yes. Otherwise per-app is the honest unit.

**macOS?** Apple provides no loopback fan-out API. Create a Multi-Output Device in Audio MIDI Setup; EchoAura lists devices and models volume/delay.

**Is my audio sent anywhere?** No. Everything is local.

## Roadmap
- Hardware-tested Windows fan-out tuning with real multi-headset rigs
- Microphone-based auto delay measurement (click calibration)
- Per-device EQ and loudness normalization
- Global hotkeys and auto scene on device connect
- Bluetooth battery display where the OS exposes it

## Contributing
See [CONTRIBUTING.md](CONTRIBUTING.md). Hardware reports are gold: headset model, OS, radio, sync result.

MIT © rafixbo
