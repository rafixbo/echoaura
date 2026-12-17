# EchoAura — Research

**Why / who:** People who own several Bluetooth headsets and speakers cannot make a PC play to all of them at once, or send a different app to each one, with per-device volume — EchoAura is the free, driver-free desktop app for that daily job (movie night with two headsets, lecture in one ear and music in another, party speakers in sync).

## Problem evidence
- Windows routes an application's audio stream to exactly one endpoint; there is no supported fan-out and no user-mode API to create a virtual endpoint (a virtual device needs a signed kernel driver). User-mode WASAPI loopback capture + re-render to several endpoints is the established driver-free architecture.
- Bluetooth A2DP has no inter-device synchronization; each device buffers differently (commonly 120–250 ms) and clocks drift, so naive duplication echoes. Per-device delay compensation plus elastic-buffer drift correction is required.
- One Bluetooth radio realistically carries one or two A2DP streams; three or more can stutter even when Windows shows them active. A second USB dongle is the practical fix, so EchoAura warns instead of pretending.
- Linux/PipeWire already has the right primitive: `module-combine-sink` (PulseAudio-compatible) and native `libpipewire-module-combine-stream` with latency compensation; per-app moves are `pactl move-sink-input`.
- macOS has no loopback fan-out API; Multi-Output/aggregate devices in Audio MIDI Setup are the honest route.

## Competitors
| Tool | Strength | Gap EchoAura fills |
|---|---|---|
| VoiceMeeter (donationware) | Powerful virtual mixer, multi-out | Virtual driver + reboot, steep learning curve, Windows only, intimidating UI |
| EarTrumpet (OSS) | Per-app volume + output switching | One output per app, no broadcast, no delay sync, Windows only |
| Audio Router / CheVolume | Per-app mirror to outputs | Abandoned/unstable on modern Windows, paid/buggy |
| SoundSwitch (OSS) | Hotkey device switching | Switching only, no mixing/routing |
| SteelSeries Sonar | Per-app virtual streams + EQ | Bloatware client, telemetry, brand lock-in |
| PipeWire combine-sink (CLI) | Real simultaneous output on Linux | Terminal-only, no per-device volume/delay UI, no scenes |
| Windows 11 Shared Audio (LE Audio) | Native two-device broadcast | Needs Bluetooth LE Audio (5.3+) PC + accessories; wired+Bluetooth mix excluded |

## Gap / why now
No free, cross-platform, Material 3 desktop app combines: multi-Bluetooth broadcast, per-device source (global or one app), per-device volume/mute, delay alignment with auto-estimate, scenes/presets, reconnect handling and honest radio limits — without a kernel driver. Bluetooth headset ownership (two pairs per household) keeps growing while OS support stays single-output.

## Technical decisions
- Electron shell + zero-dependency core: the routing/mixing/latency logic is plain JavaScript, unit-tested (78 tests), shared by UI, demo and engine. Tauri was considered; the build VM has no Rust toolchain and Electron gives identical M3 UI on Windows/Linux/macOS with mature packaging (NSIS/AppImage/deb/dmg).
- Windows: bundled C# WASAPI/CoreAudio helper (enumeration complete; loopback fan-out render loop documented, hardware test owed).
- Linux: real `pactl` combine-sink backend, sink-input app moves, per-sink volume/mute.
- Browser-tab routing is per-tab only where Chromium exposes separable renderer audio processes; Firefox is per-app. The UI says so.
