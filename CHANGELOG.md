# Changelog

## 1.2.1 - 2026-12-21
- Windows helper no longer crashes listing devices on machines with no
  audio endpoint (CI runners, headless PCs): returns an empty list.
- Release workflow publishes built platforms even if one runner is
  cancelled; CI/release matrices no longer fail-fast.

## 1.2.0 - 2026-12-21
- Fix double sound in Bluetooth earbuds: Stereo and Hands-Free endpoints of
  one physical earbud are grouped, exactly one stream per device is opened
  (Stereo preferred), and the Windows default device group never receives a
  second copy on top of its direct sound. Enforced in the routing plan and
  again inside the native WASAPI helper.
- Single-instance lock and start guard: a second app instance or repeated
  Start cannot stack render streams into the same earbuds. Capture thread
  snapshots its sink set with a generation check.
- Virtual cable support: when a virtual audio cable is the Windows default
  output, EchoAura captures it inaudibly and fans out one copy per device.
  Render sessions are named "EchoAura" so the app shows in the Windows
  volume mixer. Why EchoAura cannot itself appear in Windows Sound
  settings, and the clean virtual-cable setup: docs/WINDOWS.md.
- UI redo: Material 3 components on Microsoft Fluent acrylic/Mica glass
  over a solid base; custom glass dropdowns/menus, sliders, toggles,
  dialog, tooltips and scrollbars; no native dropdowns, no gradients.
- 93 unit tests.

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
