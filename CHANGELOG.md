# Changelog

## 1.1.0 - 2026-12-18
- Windows: real WASAPI loopback fan-out engine in the helper (capture default
  output, render to each enabled device incl. Bluetooth, per-device
  volume/mute/delay). Start/stop/toggles now control the actual engine and
  surface real errors instead of fake success.
- Windows: helper ships via extraResources so the packaged app can run it.
- Note: keep the Windows default output on speakers and enable the Bluetooth
  devices in EchoAura; the default output is the capture source.

## 1.0.0 — 2026-12-18
- Multi-Bluetooth broadcast engine: global or per-app source per device
- Per-device volume, mute, delay compensation, auto-align, sync quality meter
- Material 3 UI: dynamic tokens, dark/light, scenes, buffer profiles, level meters
- Linux PipeWire/PulseAudio backend (combine-sink, app moves, sink volume)
- Windows WASAPI helper (CoreAudio enumeration, loopback fan-out surface)
- Presets/scenes, remembered device state, tray, reconnect handling
- 78 unit tests, CI on Windows/Linux/macOS, release installers via Actions
