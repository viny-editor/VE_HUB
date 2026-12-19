# VE_HUB - teclas de atalho globais no Windows (equivalente ao bin/vehub-keys do Mac).
# Ativas só com o Premiere na frente.
# entrada: CLEAR | ADD <id> <vk> <mods> | APPLY | PAUSE | RESUME
# saída:   READY | ACTIVE <n> | INACTIVE | KEY <id> | FAIL <id> <cod>
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public static class VEKeys {
  [StructLayout(LayoutKind.Sequential)]
  struct MSG { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
  [DllImport("user32.dll")] static extern int GetMessage(out MSG m, IntPtr h, uint min, uint max);
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
  [DllImport("user32.dll")] static extern UIntPtr SetTimer(IntPtr h, UIntPtr id, uint ms, IntPtr fn);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);

  class Bind { public string Id; public uint Vk; public uint Mods; }
  static List<Bind> wanted = new List<Bind>(), pending = new List<Bind>();
  static ConcurrentQueue<string> input = new ConcurrentQueue<string>();
  static int registered = 0;
  static bool front = false, paused = false, closed = false;

  static void Say(string s) { Console.Out.WriteLine(s); Console.Out.Flush(); }

  static bool PremiereFront() {
    uint pid;
    GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    try { return Process.GetProcessById((int)pid).ProcessName.StartsWith("Adobe Premiere Pro"); }
    catch { return false; }
  }

  static void Refresh() {
    for (int i = 0; i < registered; i++) UnregisterHotKey(IntPtr.Zero, i);
    registered = 0;
    if (!front || paused) { Say("INACTIVE"); return; }
    int ok = 0;
    for (int i = 0; i < wanted.Count; i++) {
      if (RegisterHotKey(IntPtr.Zero, i, wanted[i].Mods | 0x4000u, wanted[i].Vk)) ok++;
      else Say("FAIL " + wanted[i].Id + " " + Marshal.GetLastWin32Error());
    }
    registered = wanted.Count;
    Say("ACTIVE " + ok);
  }

  static void Handle(string line) {
    string[] p = line.Trim().Split(' ');
    if (p[0] == "CLEAR") pending = new List<Bind>();
    else if (p[0] == "ADD" && p.Length == 4) pending.Add(new Bind { Id = p[1], Vk = uint.Parse(p[2]), Mods = uint.Parse(p[3]) });
    else if (p[0] == "APPLY") { List<Bind> next = new List<Bind>(pending); for (int i = 0; i < registered; i++) UnregisterHotKey(IntPtr.Zero, i); registered = 0; wanted = next; Refresh(); }
    else if (p[0] == "PAUSE") { paused = true; Refresh(); }
    else if (p[0] == "RESUME") { paused = false; Refresh(); }
  }

  public static void Run() {
    Thread reader = new Thread(delegate () {
      string line;
      while ((line = Console.In.ReadLine()) != null) input.Enqueue(line);
      closed = true;   // o painel fechou
    });
    reader.IsBackground = true;
    reader.Start();
    front = PremiereFront();
    SetTimer(IntPtr.Zero, UIntPtr.Zero, 100, IntPtr.Zero);
    Say("READY");
    MSG m;
    while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) {
      if (m.message == 0x0312) {          // WM_HOTKEY
        int i = (int)m.wParam.ToUInt32();
        if (i < wanted.Count) Say("KEY " + wanted[i].Id);
      } else if (m.message == 0x0113) {   // WM_TIMER
        if (closed) return;
        string line;
        while (input.TryDequeue(out line)) Handle(line);
        bool now = PremiereFront();
        if (now != front) { front = now; Refresh(); }
      }
    }
  }
}
'@
[VEKeys]::Run()
