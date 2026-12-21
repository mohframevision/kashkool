# Talks to the off-screen test window by window messages only; never touches the real mouse or keyboard.
param([int]$Id, [string]$Do, [string]$Text)
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public class W { public delegate bool P(IntPtr h, IntPtr l);
[DllImport("user32.dll")] public static extern bool EnumWindows(P p, IntPtr l);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, string l);
[DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr h, P p, IntPtr l);
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n); 
public static IntPtr Find(uint id, string t) { IntPtr r = IntPtr.Zero; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); var s = new StringBuilder(200); GetWindowText(h, s, 200); if (p == id && s.ToString() == t) { r = h; return false; } return true; }, IntPtr.Zero); return r; }
public static void Each(IntPtr w, uint id, Action<IntPtr> f) { f(w); EnumChildWindows(w, (h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == id) f(h); return true; }, IntPtr.Zero); }
public static IntPtr Edit(IntPtr w) { IntPtr r = IntPtr.Zero; EnumChildWindows(w, (h, l) => { var s = new StringBuilder(200); GetClassName(h, s, 200); if (s.ToString().ToUpper().Contains("EDIT")) { r = h; return false; } return true; }, IntPtr.Zero); return r; } }
'@
$k = -join [char[]](0x643,0x634,0x643,0x648,0x644)
$m = [W]::Find($Id, $k)
switch ($Do) {
  'lang' { [W]::Each($m, $Id, { param($h) foreach ($l in 0x04090409, 0x04010401) { [void][W]::PostMessage($h, 0x51, 0, $l) } }) }
  'visible' { [W]::IsWindowVisible($m) }
  'close' { [void][W]::PostMessage($m, 0x112, 0xF060, 0) }
  'shutdown' { [void][W]::SendMessage($m, 0x11, 0, $null); [void][W]::SendMessage($m, 0x16, 1, $null) }
  'quit' { [void][W]::PostMessage($m, 0x8001, 0, 0) }
  'note' {
    [void][W]::PostMessage($m, 0x312, 1, 0); Start-Sleep -Milliseconds 700
    $t = -join [char[]](0x645,0x644,0x627,0x62D,0x638,0x629,0x20,0x633,0x631,0x64A,0x639,0x629,0x20,0x625,0x644,0x649,0x20,0x627,0x644,0x648,0x627,0x631,0x62F)
    $c = [W]::Find($Id, $t); $e = [W]::Edit($c)
    [void][W]::SendMessage($e, 0xC, 0, $Text); [void][W]::PostMessage($e, 0x100, 13, 0); Start-Sleep -Milliseconds 300
    "$c $e " + [W]::IsWindowVisible($c)
  }
}
