# Architecture

```
Renderer (Material 3 UI) --IPC--> Electron main --> BroadcastEngine (core)
                                                     | devices / routes / delay lines
                                                     +--> Linux: pactl combine-sink, move-sink-input, set-sink-volume
                                                     +--> Windows: EchoAuraHelper.exe (WASAPI loopback fan-out)
                                                     +--> macOS: CoreAudio listing + aggregate-device guidance
Demo (GitHub Pages): same renderer, labelled simulation, same routing model
```

## Modules
- `src/core/devices.js` — device model, classification, latency estimates, radio warning
- `src/core/routing.js` — global vs per-app routes, validation, tab-routing support
- `src/core/mixer.js` — gain/dB, delay lines, ring buffers, drift correction (ppm), resampling, levels
- `src/core/latency.js` — alignment to slowest device, sync spread/quality, buffer profiles
- `src/core/engine.js` — broadcast engine: routes, per-device gain+delay frame processing, reconnect events, stats
- `src/core/backends.js` — pactl parsers/commands, Windows helper protocol, macOS parsing, capability table
- `src/core/presets.js` — scenes + user presets (export/import JSON)
- `src/core/store.js` — atomic JSON settings, remembered per-device state
- `src/main/` — Electron window, tray, IPC, backend orchestration
- `native/windows/EchoAuraHelper.cs` — CoreAudio enumeration + WASAPI fan-out control surface

## Sync model
Each enabled device has an estimated/measured latency. Auto-align delays faster devices so all arrive at the slowest device's time. Elastic ring buffers with ppm resample nudges absorb clock drift. Buffer profiles (Latency/Balanced/Stable) trade delay for Bluetooth stability.

## Honest limits
- Bluetooth hardware was not available in the build VM; Windows fan-out and real multi-headset sync need a PC test with real devices.
- Three or more A2DP streams on one radio can stutter regardless of software.
- Per-tab routing depends on the browser exposing separable audio processes.
- macOS broadcast requires a Multi-Output Device; there is no loopback fan-out API.
