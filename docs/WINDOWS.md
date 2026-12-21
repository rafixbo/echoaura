# EchoAura on Windows: sound settings, double sound, and the clean setup

## Why EchoAura does not appear in Windows Sound settings

Windows Sound settings lists **audio endpoints** (speakers, headphones,
virtual cables). Endpoints are created by **kernel-mode audio drivers**.
There is no user-mode API for an app to register itself as an output
device, and Windows only loads kernel drivers that Microsoft has signed
(attestation signing needs a Partner Center account and an EV certificate).
EchoAura is a user-mode app, so by itself it cannot appear in the Windows
output list. That is a Windows platform rule, not a bug we can code around.

What EchoAura does appear in: the **Windows volume mixer** while
broadcasting. Its render sessions are named "EchoAura" (since v1.2.0), so
you can find and adjust its level there.

## The clean setup (recommended): a virtual cable as Windows default

Install a signed virtual audio cable, set it as the Windows default
output, and EchoAura captures it inaudibly and fans the sound out to every
enabled device, exactly one copy each. The cable appears in Windows Sound
settings like any other output device, and there is no double sound
because nothing audible plays the original.

1. Install a virtual audio cable, for example
   [VB-CABLE](https://vb-audio.com/Cable/) (donationware) or the open
   source Virtual Audio Driver. Follow that product's own installer.
2. Windows Settings → System → Sound → Output: choose the cable
   (for example "CABLE Input").
3. Open EchoAura, enable your earbuds/headsets (the Stereo endpoint),
   and press Start broadcast.
4. EchoAura detects the virtual default, captures it, and sends one
   stream to each enabled physical device.

EchoAura does not bundle a driver: redistributing and signing one needs
the driver's own licence and Microsoft attestation signing.

## Without a virtual cable: how v1.2.0 avoids double sound

One Bluetooth earbud exposes **two** Windows render endpoints:
"Headphones (… Stereo)" and "Headset (… Hands-Free AG Audio)". They are
the same ears. Earlier versions skipped only the exact Windows default
endpoint, so the sibling endpoint of the same earbud could still receive
a delayed copy on top of the direct sound — heard twice.

Since v1.2.0:

- Endpoints are grouped by physical device; exactly **one stream per
  device** is opened, Stereo preferred over Hands-Free.
- The Windows default device group **never receives a copy** — it already
  plays the original directly. It is labelled "direct" in the app.
- A second EchoAura instance cannot open a second helper and render a
  second copy into the same earbuds (single-instance lock).
- Repeated Start presses cannot stack render streams.

One honest remainder: without a virtual cable, the Windows default
device stays audible. If the default is your speakers and you also enable
earbuds, you hear the speakers plus the earbuds in the room. Either make
the earbuds the Windows default (they then play directly, once, and other
enabled devices get a copy) or use the virtual-cable setup above.

## Test checklist

1. Earbud as Windows default, enable only the earbud, Start: sound once,
   no echo. Status says direct.
2. Earbud default + second headset enabled, Start: both hear it, neither
   hears it twice.
3. Virtual cable installed and set as Windows default, enable earbuds,
   Start: earbuds hear it once; the cable is visible in Windows Sound
   settings; "EchoAura" is visible in the volume mixer while playing.
4. Open EchoAura twice: the second launch focuses the first window.
5. Stop broadcast: all copies stop; the Windows default keeps playing.
