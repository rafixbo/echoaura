// EchoAura Windows helper: real WASAPI loopback fan-out engine.
//
// Modes:
//   EchoAuraHelper.exe list-devices   -> one JSON line with render endpoints
//   EchoAuraHelper.exe list-apps      -> one JSON line (session list; may be empty)
//   EchoAuraHelper.exe status         -> one JSON line
//   EchoAuraHelper.exe serve          -> long-running engine, JSON lines on
//                                        stdin (commands) and stdout (events)
//
// Serve commands:
//   {"cmd":"start","devices":[{"id":"...","volume":0.8,"muted":false,"delayMs":0}]}
//   {"cmd":"set-volume","id":"...","volume":0.5,"muted":false}
//   {"cmd":"set-delay","id":"...","delayMs":120}
//   {"cmd":"list-devices"}
//   {"cmd":"stop"}  {"cmd":"ping"}  {"cmd":"quit"}
// Events: {"event":"ready"|"started"|"stopped"|"devices"|"error"|"pong", ...}
//
// Audio path: IAudioClient loopback capture on the default render endpoint,
// per-target IAudioClient render clients (Bluetooth A2DP endpoints included),
// float32 conversion, linear resampling when formats differ, per-device gain,
// mute and delay line.
//
// Double-sound guard (v1.2.0): one physical Bluetooth earbud exposes two
// render endpoints, Stereo (A2DP) and Hands-Free (HFP). v1.1.0 skipped only
// the exact default endpoint id, so the sibling endpoint of the same earbud
// still received a delayed copy on top of the direct sound: heard twice.
// Now endpoints are grouped by physical device, exactly one stream per group
// is opened (Stereo preferred), and the capture (Windows default) group
// never receives a copy because it already plays the original directly.
// If the Windows default is a virtual cable endpoint, capture is inaudible
// and every enabled physical device gets exactly one copy. EchoAura itself
// cannot appear as a Windows output device without a signed virtual audio
// driver; see docs/WINDOWS.md. Render sessions are named "EchoAura" so the
// app shows in the Windows volume mixer while broadcasting.
// No kernel driver, no admin rights. Built with csc (C# 5 compatible).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace EchoAuraHelper
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumerator { }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
        int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
        int RegisterEndpointNotificationCallback(IntPtr client);
        int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection
    {
        int GetCount(out uint count);
        int Item(uint index, out IMMDevice device);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice
    {
        int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        int OpenPropertyStore(int access, out IPropertyStore store);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetState(out int state);
    }

    [Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        int GetCount(out uint count);
        int GetAt(uint index, out PropertyKey key);
        int GetValue(ref PropertyKey key, out PropVariant value);
        int SetValue(ref PropertyKey key, ref PropVariant value);
        int Commit();
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PropertyKey { public Guid fmtid; public uint pid; }

    [StructLayout(LayoutKind.Explicit)]
    struct PropVariant
    {
        [FieldOffset(0)] public short vt;
        [FieldOffset(8)] public IntPtr pointerValue;
    }

    [Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        int Initialize(int shareMode, uint streamFlags, long bufferDuration, long periodicity, IntPtr format, ref Guid sessionGuid);
        int GetBufferSize(out uint numBufferFrames);
        int GetStreamLatency(out long latency);
        int GetCurrentPadding(out uint numPaddingFrames);
        int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closestMatch);
        int GetMixFormat(out IntPtr deviceFormat);
        int GetDevicePeriod(out long defaultPeriod, out long minimumPeriod);
        int Start();
        int Stop();
        int Reset();
        int SetEventHandle(IntPtr eventHandle);
        int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient
    {
        int GetBuffer(out IntPtr data, out uint numFrames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        int ReleaseBuffer(uint numFrames);
        int GetNextPacketSize(out uint numFrames);
    }

    [Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioRenderClient
    {
        int GetBuffer(uint numFrames, out IntPtr data);
        int ReleaseBuffer(uint numFrames, uint flags);
    }

    [Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl
    {
        int GetState(out int state);
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr eventContext);
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, IntPtr eventContext);
    }

    class WaveFormat
    {
        public int Channels;
        public int SampleRate;
        public int BitsPerSample;
        public bool IsFloat;
        public int BlockAlign { get { return Channels * (BitsPerSample / 8); } }
    }

    static class Native
    {
        [DllImport("ole32.dll")]
        public static extern void CoTaskMemFree(IntPtr ptr);
        [DllImport("kernel32.dll", SetLastError = true)]
        public static extern IntPtr CreateEvent(IntPtr attrs, bool manualReset, bool initialState, string name);
        [DllImport("kernel32.dll")]
        public static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
        [DllImport("kernel32.dll")]
        public static extern bool CloseHandle(IntPtr handle);

        public static WaveFormat ReadFormat(IntPtr p)
        {
            short tag = Marshal.ReadInt16(p, 0);
            WaveFormat f = new WaveFormat();
            f.Channels = Marshal.ReadInt16(p, 2);
            f.SampleRate = Marshal.ReadInt32(p, 4);
            f.BitsPerSample = Marshal.ReadInt16(p, 14);
            f.IsFloat = tag == 3;
            if (tag == unchecked((short)0xFFFE)) // WAVE_FORMAT_EXTENSIBLE
            {
                byte[] guid = new byte[16];
                Marshal.Copy(IntPtr.Add(p, 24), guid, 0, 16);
                f.IsFloat = guid[0] == 3 && guid[1] == 0;
                short validBits = Marshal.ReadInt16(p, 18);
                if (validBits > 0 && validBits < f.BitsPerSample) { /* container bits stay */ }
            }
            return f;
        }
    }

    static class Json
    {
        public static string Escape(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"")
                .Replace("\n", "\\n").Replace("\r", "\\r");
        }
        public static string GetString(string json, string key)
        {
            Match m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"");
            if (!m.Success) return null;
            return m.Groups[1].Value.Replace("\\\"", "\"").Replace("\\\\", "\\");
        }
        public static double GetNumber(string json, string key, double fallback)
        {
            Match m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*(-?[0-9]+(?:\\.[0-9]+)?)");
            double v;
            if (m.Success && double.TryParse(m.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out v)) return v;
            return fallback;
        }
        public static bool GetBool(string json, string key, bool fallback)
        {
            Match m = Regex.Match(json, "\"" + key + "\"\\s*:\\s*(true|false)");
            return m.Success ? m.Groups[1].Value == "true" : fallback;
        }
        public static List<string> GetObjects(string json, string key)
        {
            List<string> result = new List<string>();
            int start = json.IndexOf("\"" + key + "\"", StringComparison.Ordinal);
            if (start < 0) return result;
            int open = json.IndexOf('[', start);
            if (open < 0) return result;
            int depth = 0; bool inString = false; int objStart = -1;
            for (int i = open; i < json.Length; i++)
            {
                char c = json[i];
                if (inString)
                {
                    if (c == '\\') i++;
                    else if (c == '"') inString = false;
                    continue;
                }
                if (c == '"') inString = true;
                else if (c == '{') { if (depth == 0) objStart = i; depth++; }
                else if (c == '}')
                {
                    depth--;
                    if (depth == 0 && objStart >= 0) { result.Add(json.Substring(objStart, i - objStart + 1)); objStart = -1; }
                }
                else if (c == ']' && depth == 0) break;
            }
            return result;
        }
    }

    class DeviceInfo
    {
        public string Id;
        public string Name;
        public bool IsDefault;
        public string GroupKey { get { return Endpoint.GroupKey(Name); } }
        public string Role { get { return Endpoint.Role(Name); } }
        public bool IsVirtual { get { return Endpoint.IsVirtual(Name); } }
    }

    // Physical-device grouping, mirrored in src/core/devices.js.
    static class Endpoint
    {
        public static bool IsVirtual(string name)
        {
            string n = (name ?? "").ToLowerInvariant();
            return n.Contains("vb-audio") || n.Contains("virtual cable") ||
                   n.Contains("cable input") || n.Contains("cable output") ||
                   n.Contains("voicemeeter") || n.Contains("virtual audio") ||
                   n.Contains("echoaura");
        }
        public static string Role(string name)
        {
            string n = (name ?? "").ToLowerInvariant();
            if (n.Contains("hands-free") || n.Contains("hands free") ||
                n.Contains("hfp") || n.Contains("ag audio")) return "hands-free";
            if (n.Contains("stereo") || n.Contains("a2dp")) return "stereo";
            return "standard";
        }
        public static int RoleRank(string role)
        {
            return role == "stereo" ? 0 : role == "standard" ? 1 : 2;
        }
        public static string GroupKey(string name)
        {
            string text = (name ?? "").Trim();
            int open = text.IndexOf('(');
            int close = text.LastIndexOf(')');
            string core = open >= 0 && close > open ? text.Substring(open + 1, close - open - 1) : text;
            core = Regex.Replace(core, @"\b(stereo|hands[- ]free( ag audio)?|ag audio|hfp|a2dp)\b", " ",
                                 RegexOptions.IgnoreCase);
            core = Regex.Replace(core, @"\s+", " ").Trim().ToLowerInvariant();
            return core.Length > 0 ? core : text.ToLowerInvariant();
        }
    }

    static class Devices
    {
        public static IMMDeviceEnumerator Enumerator()
        {
            return (IMMDeviceEnumerator)new MMDeviceEnumerator();
        }

        public static string DefaultId(IMMDeviceEnumerator en)
        {
            try
            {
                IMMDevice device;
                if (en.GetDefaultAudioEndpoint(0, 0, out device) != 0) return null; // eRender, eConsole
                string id; device.GetId(out id);
                return id;
            }
            catch { return null; } // no audio device (CI runner, headless PC)
        }

        public static List<DeviceInfo> List()
        {
            List<DeviceInfo> result = new List<DeviceInfo>();
            IMMDeviceEnumerator en;
            try { en = Enumerator(); }
            catch { return result; } // audio service unavailable: empty list, not a crash
            string defaultId = DefaultId(en);
            IMMDeviceCollection collection;
            try
            {
                if (en.EnumAudioEndpoints(0, 1, out collection) != 0) return result;
            }
            catch { return result; } // Element not found on device-less machines
            uint count; collection.GetCount(out count);
            PropertyKey nameKey = new PropertyKey { fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), pid = 14 };
            for (uint i = 0; i < count; i++)
            {
                IMMDevice device; collection.Item(i, out device);
                string id; device.GetId(out id);
                string name = id;
                IPropertyStore store;
                if (device.OpenPropertyStore(0, out store) == 0)
                {
                    PropVariant value;
                    if (store.GetValue(ref nameKey, out value) == 0 && value.pointerValue != IntPtr.Zero)
                        name = Marshal.PtrToStringUni(value.pointerValue) ?? id;
                }
                result.Add(new DeviceInfo { Id = id, Name = name, IsDefault = id == defaultId });
            }
            return result;
        }

        public static string ListJson()
        {
            StringBuilder sb = new StringBuilder("{\"devices\":[");
            List<DeviceInfo> list = List();
            for (int i = 0; i < list.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append("{\"id\":\"").Append(Json.Escape(list[i].Id))
                  .Append("\",\"name\":\"").Append(Json.Escape(list[i].Name))
                  .Append("\",\"connected\":true,\"isDefault\":").Append(list[i].IsDefault ? "true" : "false")
                  .Append(",\"groupKey\":\"").Append(Json.Escape(list[i].GroupKey))
                  .Append("\",\"endpointRole\":\"").Append(list[i].Role)
                  .Append("\",\"isVirtual\":").Append(list[i].IsVirtual ? "true" : "false").Append("}");
            }
            return sb.Append("]}").ToString();
        }
    }

    class Sink
    {
        public string Id;
        public double Volume = 0.8;
        public bool Muted;
        public int DelayMs;
        public WaveFormat Format;
        public IAudioClient Client;
        public IAudioRenderClient Render;
        public IntPtr EventHandle;
        public Thread Worker;
        public volatile bool Running;
        readonly Queue<float> queue = new Queue<float>();
        readonly object gate = new object();
        int delayFramesPending;

        public void SetDelay(int ms)
        {
            DelayMs = ms;
            lock (gate) { delayFramesPending = (int)((long)Format.SampleRate * ms / 1000); }
        }

        // Convert captured interleaved float frames into this sink's format.
        public void Push(float[] samples, int frames, WaveFormat source)
        {
            if (frames <= 0) return;
            double ratio = (double)source.SampleRate / Format.SampleRate;
            int outFrames = Math.Max(1, (int)(frames / ratio));
            lock (gate)
            {
                // Cap the queue at about 2 seconds so a stalled device cannot
                // grow memory or drift far behind the others.
                int cap = Format.SampleRate * Format.Channels * 2;
                while (queue.Count > cap) queue.Dequeue();
                for (int i = 0; i < outFrames; i++)
                {
                    double pos = i * ratio;
                    int i0 = Math.Min(frames - 1, (int)pos);
                    int i1 = Math.Min(frames - 1, i0 + 1);
                    double frac = pos - i0;
                    for (int ch = 0; ch < Format.Channels; ch++)
                    {
                        int sc = Math.Min(ch, source.Channels - 1);
                        float a = samples[i0 * source.Channels + sc];
                        float b = samples[i1 * source.Channels + sc];
                        queue.Enqueue((float)(a + (b - a) * frac));
                    }
                }
            }
        }

        int Pull(float[] buffer, int frames)
        {
            int wanted = frames * Format.Channels;
            int got = 0;
            lock (gate)
            {
                if (delayFramesPending > 0)
                {
                    int silent = Math.Min(frames, delayFramesPending);
                    delayFramesPending -= silent;
                    got = silent * Format.Channels;
                    for (int i = 0; i < got; i++) buffer[i] = 0f;
                    if (silent == frames) return frames;
                }
                while (got < wanted && queue.Count > 0) buffer[got++] = queue.Dequeue();
            }
            for (int i = got; i < wanted; i++) buffer[i] = 0f;
            return frames;
        }

        public void Run()
        {
            uint bufferFrames;
            Client.GetBufferSize(out bufferFrames);
            float[] buffer = new float[bufferFrames * Format.Channels];
            byte[] bytes = new byte[bufferFrames * Format.BlockAlign];
            Client.Start();
            while (Running)
            {
                Native.WaitForSingleObject(EventHandle, 200);
                if (!Running) break;
                uint padding;
                if (Client.GetCurrentPadding(out padding) != 0) continue;
                uint free = bufferFrames - padding;
                if (free == 0) continue;
                Pull(buffer, (int)free);
                double gain = Muted ? 0.0 : Volume;
                int total = (int)free * Format.Channels;
                if (Format.IsFloat && Format.BitsPerSample == 32)
                {
                    for (int i = 0; i < total; i++)
                    {
                        float v = (float)Math.Max(-1.0, Math.Min(1.0, buffer[i] * gain));
                        byte[] b = BitConverter.GetBytes(v);
                        bytes[i * 4] = b[0]; bytes[i * 4 + 1] = b[1]; bytes[i * 4 + 2] = b[2]; bytes[i * 4 + 3] = b[3];
                    }
                }
                else // 16-bit PCM
                {
                    for (int i = 0; i < total; i++)
                    {
                        double v = Math.Max(-1.0, Math.Min(1.0, buffer[i] * gain));
                        short s = (short)(v * 32767);
                        bytes[i * 2] = (byte)(s & 0xFF); bytes[i * 2 + 1] = (byte)((s >> 8) & 0xFF);
                    }
                }
                IntPtr data;
                if (Render.GetBuffer(free, out data) == 0)
                {
                    Marshal.Copy(bytes, 0, data, (int)free * Format.BlockAlign);
                    Render.ReleaseBuffer(free, 0);
                }
            }
            try { Client.Stop(); } catch { }
        }
    }

    class Engine
    {
        readonly object emitGate = new object();
        List<Sink> sinks = new List<Sink>();
        IAudioClient captureClient;
        IAudioCaptureClient capture;
        WaveFormat captureFormat;
        IntPtr captureEvent;
        Thread captureThread;
        volatile bool running;
        volatile int generation;

        public void Emit(string json)
        {
            lock (emitGate) { Console.WriteLine(json); Console.Out.Flush(); }
        }
        public void EmitError(string message)
        {
            Emit("{\"event\":\"error\",\"message\":\"" + Json.Escape(message) + "\"}");
        }

        static IAudioClient Activate(IMMDevice device)
        {
            Guid iid = new Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2");
            object iface;
            int hr = device.Activate(ref iid, 23 /*CLSCTX_ALL*/, IntPtr.Zero, out iface);
            if (hr != 0) throw new Exception("Activate IAudioClient failed 0x" + hr.ToString("X8"));
            return (IAudioClient)iface;
        }

        static WaveFormat InitClient(IAudioClient client, uint flags, IntPtr eventHandle)
        {
            IntPtr fmtPtr;
            int hr = client.GetMixFormat(out fmtPtr);
            if (hr != 0) throw new Exception("GetMixFormat failed 0x" + hr.ToString("X8"));
            WaveFormat format = Native.ReadFormat(fmtPtr);
            Guid session = Guid.Empty;
            // 0 = AUDCLNT_SHAREMODE_SHARED, duration 0 = device default period.
            hr = client.Initialize(0, flags, 0, 0, fmtPtr, ref session);
            Native.CoTaskMemFree(fmtPtr);
            if (hr != 0) throw new Exception("IAudioClient.Initialize failed 0x" + hr.ToString("X8"));
            if (eventHandle != IntPtr.Zero)
            {
                hr = client.SetEventHandle(eventHandle);
                if (hr != 0) throw new Exception("SetEventHandle failed 0x" + hr.ToString("X8"));
            }
            return format;
        }

        public void Start(string commandJson)
        {
            Stop(silent: true);
            int gen = ++generation;
            List<string> wanted = Json.GetObjects(commandJson, "devices");
            if (wanted.Count == 0) throw new Exception("no devices in start command");
            IMMDeviceEnumerator en = Devices.Enumerator();
            string defaultId = Devices.DefaultId(en);
            IMMDevice defaultDevice;
            if (en.GetDefaultAudioEndpoint(0, 0, out defaultDevice) != 0)
                throw new Exception("no default Windows output device found");
            Dictionary<string, DeviceInfo> byId = new Dictionary<string, DeviceInfo>();
            DeviceInfo captureInfo = null;
            foreach (DeviceInfo info in Devices.List())
            {
                byId[info.Id] = info;
                if (info.Id == defaultId) captureInfo = info;
            }
            bool virtualCapture = captureInfo != null && captureInfo.IsVirtual;
            string captureGroup = captureInfo != null ? captureInfo.GroupKey : null;

            // Double-sound guard: dedupe ids, one stream per physical group
            // (Stereo preferred), never copy into the capture group (it plays
            // the original directly), never render into a virtual endpoint.
            wanted.Sort(delegate(string a, string b)
            {
                DeviceInfo ia, ib;
                int ra = byId.TryGetValue(Json.GetString(a, "id") ?? "", out ia) ? Endpoint.RoleRank(ia.Role) : 1;
                int rb = byId.TryGetValue(Json.GetString(b, "id") ?? "", out ib) ? Endpoint.RoleRank(ib.Role) : 1;
                return ra.CompareTo(rb);
            });
            List<string> skipped = new List<string>();
            List<string> direct = new List<string>();
            HashSet<string> seenIds = new HashSet<string>();
            HashSet<string> seenGroups = new HashSet<string>();
            List<Sink> newSinks = new List<Sink>();
            foreach (string obj in wanted)
            {
                string id = Json.GetString(obj, "id");
                if (string.IsNullOrEmpty(id)) continue;
                DeviceInfo info;
                byId.TryGetValue(id, out info);
                string name = info != null ? info.Name : id;
                string group = info != null ? info.GroupKey : id;
                if (!seenIds.Add(id)) { skipped.Add(name + ": duplicate-endpoint"); continue; }
                if (info != null && info.IsVirtual) { skipped.Add(name + ": virtual-endpoint-is-capture-source"); continue; }
                if (!virtualCapture && captureGroup != null && group == captureGroup)
                {
                    direct.Add(name);
                    skipped.Add(name + ": direct-windows-default");
                    continue;
                }
                if (!seenGroups.Add(group)) { skipped.Add(name + ": merged-sibling-endpoint"); continue; }
                IMMDevice device;
                int hr = en.GetDevice(id, out device);
                if (hr != 0) throw new Exception("device not found: " + id);
                Sink sink = new Sink();
                sink.Id = id;
                sink.Volume = Json.GetNumber(obj, "volume", 0.8);
                sink.Muted = Json.GetBool(obj, "muted", false);
                sink.Client = Activate(device);
                sink.EventHandle = Native.CreateEvent(IntPtr.Zero, false, false, null);
                // AUDCLNT_STREAMFLAGS_EVENTCALLBACK = 0x00040000
                sink.Format = InitClient(sink.Client, 0x00040000, sink.EventHandle);
                Guid renderIid = new Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2");
                object render;
                hr = sink.Client.GetService(ref renderIid, out render);
                if (hr != 0) throw new Exception("GetService IAudioRenderClient failed 0x" + hr.ToString("X8"));
                sink.Render = (IAudioRenderClient)render;
                NameSession(sink.Client);
                sink.SetDelay((int)Json.GetNumber(obj, "delayMs", 0));
                newSinks.Add(sink);
            }
            if (newSinks.Count == 0)
                throw new Exception("no render target left after the double-sound guard; the Windows default device already plays directly, enable another device or set a virtual cable as the Windows default output");

            captureClient = Activate(defaultDevice);
            captureEvent = Native.CreateEvent(IntPtr.Zero, false, false, null);
            // LOOPBACK 0x00020000 | EVENTCALLBACK 0x00040000
            captureFormat = InitClient(captureClient, 0x00020000 | 0x00040000, captureEvent);
            Guid captureIid = new Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317");
            object cap;
            int chr = captureClient.GetService(ref captureIid, out cap);
            if (chr != 0) throw new Exception("GetService IAudioCaptureClient failed 0x" + chr.ToString("X8"));
            capture = (IAudioCaptureClient)cap;

            sinks = newSinks;
            running = true;
            foreach (Sink sink in sinks)
            {
                sink.Running = true;
                Sink captured = sink;
                sink.Worker = new Thread(delegate() { captured.Run(); });
                sink.Worker.IsBackground = true;
                sink.Worker.Start();
            }
            // Snapshot everything the capture thread touches: a stale thread
            // from a previous start can never push into the new sink set.
            IAudioCaptureClient capSnapshot = capture;
            WaveFormat fmtSnapshot = captureFormat;
            IntPtr eventSnapshot = captureEvent;
            List<Sink> sinkSnapshot = new List<Sink>(sinks);
            captureThread = new Thread(delegate()
            {
                CaptureLoop(gen, capSnapshot, fmtSnapshot, eventSnapshot, sinkSnapshot);
            });
            captureThread.IsBackground = true;
            captureThread.Start();
            captureClient.Start();

            StringBuilder sb = new StringBuilder("{\"event\":\"started\",\"devices\":[");
            for (int i = 0; i < sinks.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append("\"").Append(Json.Escape(sinks[i].Id)).Append("\"");
            }
            sb.Append("],\"skippedDefault\":").Append(skipped.Count)
              .Append(",\"captureName\":\"").Append(Json.Escape(captureInfo != null ? captureInfo.Name : ""))
              .Append("\",\"virtualCapture\":").Append(virtualCapture ? "true" : "false")
              .Append(",\"direct\":[");
            for (int i = 0; i < direct.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append("\"").Append(Json.Escape(direct[i])).Append("\"");
            }
            sb.Append("],\"skipped\":[");
            for (int i = 0; i < skipped.Count; i++)
            {
                if (i > 0) sb.Append(",");
                sb.Append("\"").Append(Json.Escape(skipped[i])).Append("\"");
            }
            sb.Append("],\"sampleRate\":").Append(captureFormat.SampleRate)
              .Append(",\"channels\":").Append(captureFormat.Channels).Append("}");
            Emit(sb.ToString());
        }

        // Name the render session so EchoAura appears in the Windows volume
        // mixer while broadcasting (it is not an output device by itself).
        static void NameSession(IAudioClient client)
        {
            try
            {
                Guid iid = new Guid("F4B1A599-7266-4319-A8CA-E70ACB11E8CD");
                object svc;
                if (client.GetService(ref iid, out svc) == 0)
                    ((IAudioSessionControl)svc).SetDisplayName("EchoAura", IntPtr.Zero);
            }
            catch { /* naming is cosmetic, never block audio */ }
        }

        void CaptureLoop(int gen, IAudioCaptureClient cap, WaveFormat fmt,
                         IntPtr eventHandle, List<Sink> targets)
        {
            while (running && gen == generation)
            {
                Native.WaitForSingleObject(eventHandle, 200);
                if (!running || gen != generation) break;
                uint packet;
                while (running && gen == generation &&
                       cap.GetNextPacketSize(out packet) == 0 && packet > 0)
                {
                    IntPtr data; uint frames; uint flags; ulong pos; ulong qpc;
                    if (cap.GetBuffer(out data, out frames, out flags, out pos, out qpc) != 0) break;
                    float[] samples = new float[frames * fmt.Channels];
                    bool silent = (flags & 2) != 0; // AUDCLNT_BUFFERFLAGS_SILENT
                    if (!silent && data != IntPtr.Zero)
                    {
                        if (fmt.IsFloat && fmt.BitsPerSample == 32)
                        {
                            Marshal.Copy(data, samples, 0, samples.Length);
                        }
                        else if (fmt.BitsPerSample == 16)
                        {
                            short[] raw = new short[samples.Length];
                            Marshal.Copy(data, raw, 0, raw.Length);
                            for (int i = 0; i < raw.Length; i++) samples[i] = raw[i] / 32768f;
                        }
                        else if (fmt.BitsPerSample == 32)
                        {
                            int[] raw = new int[samples.Length];
                            Marshal.Copy(data, raw, 0, raw.Length);
                            for (int i = 0; i < raw.Length; i++) samples[i] = raw[i] / 2147483648f;
                        }
                    }
                    cap.ReleaseBuffer(frames);
                    foreach (Sink sink in targets) sink.Push(samples, (int)frames, fmt);
                }
            }
        }

        public void SetVolume(string commandJson)
        {
            string id = Json.GetString(commandJson, "id");
            foreach (Sink sink in sinks)
                if (sink.Id == id)
                {
                    sink.Volume = Json.GetNumber(commandJson, "volume", sink.Volume);
                    sink.Muted = Json.GetBool(commandJson, "muted", sink.Muted);
                }
        }

        public void SetDelay(string commandJson)
        {
            string id = Json.GetString(commandJson, "id");
            foreach (Sink sink in sinks)
                if (sink.Id == id) sink.SetDelay((int)Json.GetNumber(commandJson, "delayMs", sink.DelayMs));
        }

        public void Stop(bool silent)
        {
            bool wasRunning = running;
            running = false;
            generation++;
            if (captureClient != null) { try { captureClient.Stop(); } catch { } }
            foreach (Sink sink in sinks) sink.Running = false;
            if (captureThread != null) captureThread.Join(2000);
            foreach (Sink sink in sinks) if (sink.Worker != null) sink.Worker.Join(2000);
            foreach (Sink sink in sinks) if (sink.EventHandle != IntPtr.Zero) Native.CloseHandle(sink.EventHandle);
            if (captureEvent != IntPtr.Zero) Native.CloseHandle(captureEvent);
            sinks = new List<Sink>();
            captureClient = null; capture = null; captureThread = null; captureEvent = IntPtr.Zero;
            if (!silent && wasRunning) Emit("{\"event\":\"stopped\"}");
        }

        public void Serve()
        {
            Emit("{\"event\":\"ready\",\"backend\":\"wasapi-loopback-fanout\"}");
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                line = line.Trim();
                if (line.Length == 0) continue;
                string cmd = Json.GetString(line, "cmd") ?? "";
                try
                {
                    switch (cmd)
                    {
                        case "start": Start(line); break;
                        case "stop": Stop(silent: false); Emit("{\"event\":\"stopped\"}"); break;
                        case "set-volume": SetVolume(line); break;
                        case "set-delay": SetDelay(line); break;
                        case "list-devices":
                            Emit("{\"event\":\"devices\",\"payload\":" + Devices.ListJson() + "}");
                            break;
                        case "ping": Emit("{\"event\":\"pong\",\"running\":" + (running ? "true" : "false") + "}"); break;
                        case "quit": Stop(silent: true); return;
                        default: EmitError("unknown command " + cmd); break;
                    }
                }
                catch (Exception ex)
                {
                    Stop(silent: true);
                    EmitError(ex.Message);
                }
            }
            Stop(silent: true);
        }
    }

    static class Program
    {
        static int Main(string[] args)
        {
            string action = args.Length > 0 ? args[0] : "status";
            try
            {
                switch (action)
                {
                    case "list-devices": Console.WriteLine(Devices.ListJson()); return 0;
                    case "list-apps": Console.WriteLine("{\"apps\":[]}"); return 0;
                    case "status":
                        Console.WriteLine("{\"ok\":true,\"backend\":\"wasapi-loopback-fanout\",\"engine\":\"serve\"}");
                        return 0;
                    case "serve": new Engine().Serve(); return 0;
                    default:
                        Console.Error.WriteLine("unknown action " + action + " (use serve for the engine)");
                        return 2;
                }
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex.Message);
                return 1;
            }
        }
    }
}
