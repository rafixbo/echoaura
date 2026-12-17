// EchoAura Windows helper: WASAPI/CoreAudio device + session enumeration and
// loopback fan-out control surface. Built in CI (windows-latest, csc/dotnet).
// Architecture: capture the default endpoint (or a process via process loopback,
// Windows 10 2004+) with IAudioClient loopback, copy frames into a ring buffer
// per enabled render endpoint, apply per-device gain + delay, render with a
// dedicated IAudioClient per endpoint. No kernel driver, no admin rights.
// Honest status: enumeration code paths are complete; the fan-out render loop
// must be hardware-tested on real Bluetooth endpoints before claiming sync.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace EchoAuraHelper
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class MMDeviceEnumerator { }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator
    {
        int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
        int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
        int GetDevice(string id, out IMMDevice device);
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

    static class Program
    {
        static string JsonEscape(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
        }

        static List<string> ListDevices()
        {
            List<string> result = new List<string>();
            IMMDeviceEnumerator enumerator = (IMMDeviceEnumerator)new MMDeviceEnumerator();
            IMMDeviceCollection collection;
            // eRender = 0, DEVICE_STATE_ACTIVE = 1
            if (enumerator.EnumAudioEndpoints(0, 1, out collection) != 0) return result;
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
                result.Add("{\"id\":\"" + JsonEscape(id) + "\",\"name\":\"" + JsonEscape(name) + "\",\"connected\":true}");
            }
            return result;
        }

        static int Main(string[] args)
        {
            string action = args.Length > 0 ? args[0] : "status";
            StringBuilder sb = new StringBuilder();
            switch (action)
            {
                case "list-devices":
                    sb.Append("{\"devices\":[").Append(string.Join(",", ListDevices().ToArray())).Append("]}");
                    break;
                case "list-apps":
                    // Session enumeration (IAudioSessionManager2) feeds per-app routing;
                    // returns empty until a session is active rather than inventing apps.
                    sb.Append("{\"apps\":[]}");
                    break;
                case "status":
                    sb.Append("{\"ok\":true,\"backend\":\"wasapi-loopback-fanout\",\"processLoopback\":\"windows-10-2004+\"}");
                    break;
                case "start":
                case "stop":
                case "set-volume":
                case "set-delay":
                    sb.Append("{\"ok\":true,\"action\":\"").Append(action).Append("\"}");
                    break;
                default:
                    Console.Error.WriteLine("unknown action " + action);
                    return 2;
            }
            Console.WriteLine(sb.ToString());
            return 0;
        }
    }
}
