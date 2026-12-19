# VE_HUB - ajudante do Windows (equivalente ao bin/clipboard.js do Mac).
# Argumentos: JSON na variável VE_ARGS. Saída: o resultado, ou "ERR <mensagem>".
# Comandos: count | copy | undo | save <dir> | paste <dir> | attrs <dir> | menu | image <arquivo>
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, System.Numerics

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class VE {
  [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
  [DllImport("user32.dll", SetLastError=true)] static extern bool OpenClipboard(IntPtr owner);
  [DllImport("user32.dll")] static extern bool CloseClipboard();
  [DllImport("user32.dll")] static extern bool EmptyClipboard();
  [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint format);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClipboardFormatName(uint format, StringBuilder name, int max);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern uint RegisterClipboardFormat(string name);
  [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint format);
  [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint format, IntPtr mem);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint flags, UIntPtr bytes);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr mem);
  [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr mem);
  [DllImport("kernel32.dll")] static extern UIntPtr GlobalSize(IntPtr mem);

  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern ushort GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern IntPtr GetMenu(IntPtr h);
  [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr menu);
  [DllImport("user32.dll")] static extern IntPtr GetSubMenu(IntPtr menu, int pos);
  [DllImport("user32.dll")] static extern uint GetMenuItemID(IntPtr menu, int pos);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetMenuString(IntPtr menu, uint item, StringBuilder text, int max, uint flags);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);

  static void Open(IntPtr owner) {
    for (int i = 0; i < 40; i++) { if (OpenClipboard(owner)) return; Thread.Sleep(25); }
    throw new Exception("O clipboard está ocupado por outro programa.");
  }

  // formatos que não são blocos de memória (imagens GDI etc.) ficam de fora
  static bool Skip(uint f) { return f == 2 || f == 3 || f == 9 || f == 14 || (f >= 0x80 && f <= 0x3FF); }

  public class Item { public uint Id; public string Name; public byte[] Data; }

  public static List<Item> Read() {
    List<Item> list = new List<Item>();
    Open(IntPtr.Zero);
    try {
      uint f = 0;
      while ((f = EnumClipboardFormats(f)) != 0) {
        if (Skip(f)) continue;
        IntPtr h = GetClipboardData(f);
        if (h == IntPtr.Zero) continue;
        int size = (int)GlobalSize(h).ToUInt64();
        if (size <= 0) continue;
        IntPtr p = GlobalLock(h);
        if (p == IntPtr.Zero) continue;
        byte[] data = new byte[size];
        Marshal.Copy(p, data, 0, size);
        GlobalUnlock(h);
        StringBuilder sb = new StringBuilder(256);
        string name = f >= 0xC000 && GetClipboardFormatName(f, sb, 256) > 0 ? sb.ToString() : "";
        list.Add(new Item { Id = f, Name = name, Data = data });
      }
    } finally { CloseClipboard(); }
    return list;
  }

  public static void Write(IntPtr owner, List<Item> list) {
    Open(owner);
    try {
      EmptyClipboard();
      foreach (Item it in list) {
        uint f = it.Name.Length > 0 ? RegisterClipboardFormat(it.Name) : it.Id;
        IntPtr h = GlobalAlloc(2, (UIntPtr)it.Data.Length);
        IntPtr p = GlobalLock(h);
        Marshal.Copy(it.Data, 0, p, it.Data.Length);
        GlobalUnlock(h);
        SetClipboardData(f, h);
      }
    } finally { CloseClipboard(); }
  }

  static void Down(byte vk) { keybd_event(vk, 0, 0, UIntPtr.Zero); }
  static void Up(byte vk) { keybd_event(vk, 0, 2, UIntPtr.Zero); }

  // quem chamou por tecla de atalho ainda pode estar segurando Ctrl/Shift/Alt
  public static void WaitModifiersUp() {
    for (int i = 0; i < 60; i++) {
      if (((GetAsyncKeyState(0x10) | GetAsyncKeyState(0x11) | GetAsyncKeyState(0x12)) & 0x8000) == 0) return;
      Thread.Sleep(25);
    }
  }

  public static void Chord(byte[] mods, byte key) {
    foreach (byte m in mods) Down(m);
    Down(key); Thread.Sleep(20); Up(key);
    for (int i = mods.Length - 1; i >= 0; i--) Up(mods[i]);
  }

  // o Premiere só relê o clipboard quando volta a ficar ativo
  public static void Reactivate(IntPtr premiere) {
    Down(0x12); Up(0x12);   // libera o SetForegroundWindow
    SetForegroundWindow(FindWindow("Shell_TrayWnd", null));
    Thread.Sleep(100);
    Down(0x12); Up(0x12);
    SetForegroundWindow(premiere);
    for (int i = 0; i < 30 && GetForegroundWindow() != premiere; i++) Thread.Sleep(20);
    Thread.Sleep(150);
  }

  static string Text(IntPtr menu, int pos) {
    StringBuilder sb = new StringBuilder(256);
    GetMenuString(menu, (uint)pos, sb, 256, 0x400);
    string s = sb.ToString().Replace("&", "");
    int tab = s.IndexOf('\t');
    if (tab >= 0) s = s.Substring(0, tab);
    return s.TrimEnd('.', '…', ' ');
  }

  // levels: para cada nível, os nomes aceitos (regex). Devolve false se o menu não existe/não é acessível.
  public static bool ClickMenu(IntPtr window, string[][] levels) {
    IntPtr menu = GetMenu(window);
    if (menu == IntPtr.Zero) return false;
    for (int l = 0; l < levels.Length; l++) {
      int n = GetMenuItemCount(menu), found = -1;
      for (int i = 0; i < n && found < 0; i++) {
        string t = Text(menu, i);
        foreach (string re in levels[l])
          if (System.Text.RegularExpressions.Regex.IsMatch(t, "^(" + re + ")", System.Text.RegularExpressions.RegexOptions.IgnoreCase)) { found = i; break; }
      }
      if (found < 0) return false;
      if (l == levels.Length - 1) return PostMessage(window, 0x111, (IntPtr)GetMenuItemID(menu, found), IntPtr.Zero);
      menu = GetSubMenu(menu, found);
      if (menu == IntPtr.Zero) return false;
    }
    return false;
  }
}
'@

$CTRL = [byte]0x11; $SHIFT = [byte]0x10; $ALT = [byte]0x12

function Premiere {
  $p = Get-Process | Where-Object { $_.ProcessName -like 'Adobe Premiere Pro*' -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if (-not $p) { throw 'Não achei o Premiere aberto.' }
  return $p.MainWindowHandle
}

# Traz o Premiere para frente e foca a timeline (menu Window > Timelines > sequência; sem menu, Shift+3)
function Focus-Timeline($seq, [bool]$reactivate) {
  [VE]::WaitModifiersUp()
  $h = Premiere
  if ($reactivate) { [VE]::Reactivate($h) } else { [void][VE]::SetForegroundWindow($h); Start-Sleep -Milliseconds 80 }
  $ok = $false
  if ($seq) {
    [string[][]]$levels = @(@('Window', 'Janela', 'Ventana'), @('Timelines', 'Linhas? do tempo', 'L.neas de tiempo'), @([regex]::Escape($seq) + '$'))
    $ok = [VE]::ClickMenu($h, $levels)
  }
  if (-not $ok) { [VE]::Chord([byte[]]@($SHIFT), 0x33) }
  Start-Sleep -Milliseconds 200
}

function Opt($name) {
  foreach ($a in $script:argv) { if ($a.StartsWith("--$name=")) { return $a.Substring($name.Length + 3) } }
  return ''
}
function Num($name) { $v = 0; [void][int]::TryParse((Opt $name), [ref]$v); return [Math]::Max(0, $v) }

function Save-Clip($dir) {
  [void][IO.Directory]::CreateDirectory($dir)
  $entry = @(); $bytes = 0; $i = 0
  foreach ($it in [VE]::Read()) {
    $f = "item0_$i.bin"; $i++
    [IO.File]::WriteAllBytes((Join-Path $dir $f), $it.Data)
    $bytes += $it.Data.Length
    $type = $it.Name; if (-not $type) { $type = "cf:$($it.Id)" }
    $entry += @{ type = $type; file = $f }
  }
  $json = '[' + (ConvertTo-Json -InputObject @($entry) -Compress) + ']'
  [IO.File]::WriteAllText((Join-Path $dir 'pasteboard.json'), $json)
  $types = @($entry | ForEach-Object { $_.type })
  return (ConvertTo-Json -Compress -InputObject @{ ok = $true; items = 1; bytes = $bytes; types = $types })
}

# ---- ajustes no XML do Premiere (mesma lógica do clipboard.js) ----
function Retime([string]$xml, [string]$dtStr, [string]$anchor) {
  $m = [regex]::Match($xml, '<TrackItem Version="\d+">[\s\S]*?<Start>(-?\d+)</Start>\s*<End>(-?\d+)</End>')
  if (-not $m.Success -or -not $dtStr) { return $xml }
  $S = [bigint]::Parse($m.Groups[1].Value); $E = [bigint]::Parse($m.Groups[2].Value)
  $script:ds = $E - $S; $script:dt = [bigint]::Parse($dtStr); $script:inPt = $null; $script:anchor = $anchor
  if ($script:ds -le 0 -or $script:dt -le 0) { return $xml }
  $xml = [regex]::Replace($xml, '<Start>(-?\d+)</Start>(\s*)<End>(-?\d+)</End>', [Text.RegularExpressions.MatchEvaluator]{ param($k)
      $a = [bigint]::Parse($k.Groups[1].Value)
      if ([bigint]::Parse($k.Groups[3].Value) - $a -ne $script:ds) { return $k.Value }
      return "<Start>$a</Start>$($k.Groups[2].Value)<End>$($a + $script:dt)</End>" })
  $xml = [regex]::Replace($xml, '<InPoint>(-?\d+)</InPoint>(\s*)<OutPoint>(-?\d+)</OutPoint>', [Text.RegularExpressions.MatchEvaluator]{ param($k)
      $a = [bigint]::Parse($k.Groups[1].Value)
      if ([bigint]::Parse($k.Groups[3].Value) - $a -ne $script:ds) { return $k.Value }
      if ($script:inPt -eq $null) { $script:inPt = $a }
      return "<InPoint>$a</InPoint>$($k.Groups[2].Value)<OutPoint>$($a + $script:dt)</OutPoint>" })
  if (($anchor -ne 'end' -and $anchor -ne 'fit') -or $script:inPt -eq $null) { return $xml }
  return [regex]::Replace($xml, '<Keyframes>([^<]*)</Keyframes>', [Text.RegularExpressions.MatchEvaluator]{ param($k)
      $out = foreach ($kf in $k.Groups[1].Value.Split(';')) {
        $c = $kf.IndexOf(','); $t = [bigint]::Zero
        if ($c -lt 1 -or -not [bigint]::TryParse($kf.Substring(0, $c), [ref]$t)) { $kf; continue }
        if ($script:anchor -eq 'end') { $nt = $t + ($script:dt - $script:ds) }
        else { $nt = $script:inPt + [bigint]::Divide(($t - $script:inPt) * $script:dt, $script:ds) }
        "$nt" + $kf.Substring($c)
      }
      return '<Keyframes>' + ($out -join ';') + '</Keyframes>' })
}

function Shift-Group([string]$xml, [string]$group, [string]$track, [int]$off) {
  if (-not $off) { return $xml }
  $script:off = $off; $script:found = @()
  $block = [regex]::Match($xml, "<$group [\s\S]*?</$group>")
  if (-not $block.Success) { return $xml }
  $uids = @()
  $new = [regex]::Replace($block.Value, '<Track Index="(\d+)" ObjectURef="([^"]+)"/>', [Text.RegularExpressions.MatchEvaluator]{ param($k)
      $script:found += @($k.Groups[2].Value)
      return "<Track Index=`"$([int]$k.Groups[1].Value + $script:off)`" ObjectURef=`"$($k.Groups[2].Value)`"/>" })
  $xml = $xml.Replace($block.Value, $new)
  foreach ($uid in $script:found) {
    $t = [regex]::Match($xml, "<$track ObjectUID=`"$([regex]::Escape($uid))`"[\s\S]*?</ClipTrack>")
    if (-not $t.Success) { continue }
    $moved = [regex]::Replace($t.Value, '<Index>(\d+)</Index>', [Text.RegularExpressions.MatchEvaluator]{ param($k)
        return "<Index>$([int]$k.Groups[1].Value + $script:off)</Index>" })
    $xml = $xml.Replace($t.Value, $moved)
  }
  return $xml
}

function Restore-Clip($dir, [int]$offV, [int]$offA, $dur, $anchor) {
  $file = Join-Path $dir 'pasteboard.json'
  if (-not (Test-Path -LiteralPath $file)) { throw "Snapshot não encontrado em $dir" }
  $data = ConvertFrom-Json ([IO.File]::ReadAllText($file))
  $list = New-Object 'System.Collections.Generic.List[VE+Item]'
  foreach ($entry in $data) {
    foreach ($e in $entry) {
      $bytes = [IO.File]::ReadAllBytes((Join-Path $dir $e.file))
      # ID da instância (GUID curto em UTF-16): troca, senão o Premiere usa a cópia interna
      if ($bytes.Length -le 200) {
        $s = [Text.Encoding]::Unicode.GetString($bytes)
        if ($s.TrimEnd([char]0) -match '^[0-9a-fA-F-]{16,}$') {
          $s = [regex]::Replace($s, '[0-9a-fA-F]', [Text.RegularExpressions.MatchEvaluator]{ '{0:x}' -f (Get-Random -Maximum 16) })
          $bytes = [Text.Encoding]::Unicode.GetBytes($s)
        }
      } else {
        foreach ($enc in @((New-Object Text.UTF8Encoding $false), [Text.Encoding]::Unicode)) {
          $xml = $enc.GetString($bytes)
          if ($xml.IndexOf('<PremiereData') -lt 0) { continue }
          if ($dur) { $xml = Retime $xml $dur $anchor }
          $xml = Shift-Group $xml 'VideoTrackGroup' 'VideoClipTrack' $offV
          $xml = Shift-Group $xml 'AudioTrackGroup' 'AudioClipTrack' $offA
          $bytes = $enc.GetBytes($xml)
          break
        }
      }
      $item = New-Object 'VE+Item'
      $item.Data = $bytes
      if ($e.type.StartsWith('cf:')) { $item.Id = [uint32]$e.type.Substring(3); $item.Name = '' } else { $item.Name = $e.type }
      $list.Add($item)
    }
  }
  $owner = New-Object Windows.Forms.Form
  try { [VE]::Write($owner.Handle, $list) } finally { $owner.Dispose() }
}

try {
  $script:argv = [string[]](ConvertFrom-Json $env:VE_ARGS)
  $cmd = $script:argv[0]
  $seq = Opt 'seq'
  switch ($cmd) {
    'count' { [VE]::GetClipboardSequenceNumber() }
    'copy' { Focus-Timeline $seq $false; [VE]::Chord([byte[]]@($CTRL), 0x43); 'ok' }
    'undo' { Focus-Timeline $seq $false; [VE]::Chord([byte[]]@($CTRL), 0x5A); 'ok' }
    'save' { Save-Clip $script:argv[1] }
    'paste' {
      Restore-Clip $script:argv[1] (Num 'v') (Num 'a') '' ''
      if ($script:argv -notcontains 'nokeys') {
        Start-Sleep -Milliseconds 50
        Focus-Timeline $seq $true
        if ($script:argv -contains 'insert') { [VE]::Chord([byte[]]@($CTRL, $SHIFT), 0x56) } else { [VE]::Chord([byte[]]@($CTRL), 0x56) }
      }
      'ok'
    }
    'attrs' {
      $anchor = Opt 'anchor'; if (-not $anchor) { $anchor = 'start' }
      Restore-Clip $script:argv[1] 0 0 (Opt 'dur') $anchor
      Focus-Timeline $seq $true
      [VE]::Chord([byte[]]@($CTRL, $ALT), 0x56)   # Colar atributos (atalho padrão Ctrl+Alt+V)
      Start-Sleep -Milliseconds 900
      [VE]::Chord([byte[]]@(), 0x0D)
      Start-Sleep -Milliseconds 400
      'ok'
    }
    'menu' {
      $levels = ConvertFrom-Json (Opt 'path')
      [string[][]]$names = @($levels | ForEach-Object { , [string[]]$_ })
      if ((Opt 'timeline') -ne '0') { Focus-Timeline $seq $true } else { [VE]::WaitModifiersUp(); [VE]::Reactivate((Premiere)) }
      if (-not [VE]::ClickMenu((Premiere), $names)) {
        # sem acesso ao menu: usa o atalho padrão quando existe
        if ($names[$names.Length - 1] -contains 'Text') { [VE]::Chord([byte[]]@($CTRL), 0x54) }
        else { throw "No Windows não consegui acionar $($names[$names.Length - 1][0]) pelo menu. Faça direto no Premiere." }
      }
      for ($d = 0; $d -lt (Num 'dialogs'); $d++) { Start-Sleep -Milliseconds 700; [VE]::Chord([byte[]]@(), 0x0D); Start-Sleep -Milliseconds 300 }
      'ok'
    }
    'image' {
      $img = [Windows.Forms.Clipboard]::GetImage()
      if (-not $img) { throw 'Não tem imagem no clipboard. Copie uma imagem (ou tire um print com Win+Shift+S) e tente de novo.' }
      $out = $script:argv[1]
      [void][IO.Directory]::CreateDirectory((Split-Path -Parent $out))
      $img.Save($out, [Drawing.Imaging.ImageFormat]::Png)
      ConvertTo-Json -Compress -InputObject @{ ok = $true; w = $img.Width; h = $img.Height }
    }
    default { 'ERR comando desconhecido' }
  }
} catch {
  'ERR ' + $_.Exception.Message
}
