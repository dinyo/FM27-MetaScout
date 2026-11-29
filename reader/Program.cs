using System.ComponentModel;
using System.Diagnostics;
using System.Text;

namespace FM27MetaScout.ReaderApp;

/// <summary>
/// FM27 MetaScout Reader — a one-shot, read-only scan of a running fm.exe.
///
/// The program lives outside the game folder: no DLL, no injector and no in-game
/// hotkey. The web app starts this process on "New data" and then reads
/// dump.json/status.json from %LOCALAPPDATA%\FM27MetaScout. fm.exe is opened
/// with PROCESS_VM_READ only.
///
///   FM27MetaScout.Reader.exe scan     one scan, then exit (exit code 0 = success)
/// </summary>
internal static class Program
{
    private const string Product = "FM27 MetaScout";

    private static readonly string DataDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FM27MetaScout");
    private static readonly string LogFile = Path.Combine(DataDir, "reader.log");
    private static readonly object LogLock = new();

    private static int Main(string[] args)
    {
        Directory.CreateDirectory(DataDir);
        ScanLog.Version = typeof(Program).Assembly.GetName().Version?.ToString(3) ?? "?";
        ScanLog.Info = s => Log("INFO", s);
        ScanLog.Warn = s => Log("WARN", s);
        ScanLog.Error = s => Log("ERROR", s);

        // Pure helper check: no FM process, no memory reads. "selftest" is separate
        // from the normal "scan" mode and never touches status.json or dump.json.
        if (args.Length > 0 && string.Equals(args[0], "selftest", StringComparison.OrdinalIgnoreCase))
        {
            bool ok = SignaturePattern.SelfTest();
            Console.WriteLine(ok ? $"{Product} Reader — signature pattern self-test: PASS"
                                 : $"{Product} Reader — signature pattern self-test: FAIL");
            return ok ? 0 : 1;
        }

        if (args.Length > 0 && string.Equals(args[0], "shortlist-probe", StringComparison.OrdinalIgnoreCase))
            return ProbeShortlist();
        if (args.Length > 0 && string.Equals(args[0], "shortlist", StringComparison.OrdinalIgnoreCase))
            return ReadShortlist();
        if (args.Length > 0 && string.Equals(args[0], "region-probe", StringComparison.OrdinalIgnoreCase))
            return ProbeRegions();

        string mode = args.Length == 0 ? "scan" : args[0];
        if (!string.Equals(mode, "scan", StringComparison.OrdinalIgnoreCase))
        {
            Console.WriteLine($"{Product} Reader — usage: FM27MetaScout.Reader.exe scan|shortlist");
            return 64;
        }

        try { return Scan(); }
        catch (Exception e)
        {
            ScanLog.Error($"Scan aborted: {e}");
            SnapshotCapture.WriteError($"{Product} could not complete the scan: {e.Message}");
            return 1;
        }
    }

    private static int Scan()
    {
        using var fm = FindFm(out bool denied);
        if (fm == null)
        {
            if (denied)
            {
                // An fm.exe we cannot open is almost always a game running with
                // elevated rights. Reporting "FM is not running" would be misleading.
                ScanLog.Warn("fm.exe is present but cannot be opened (access denied).");
                SnapshotCapture.WriteError(
                    $"Football Manager is running with elevated permissions, so {Product} cannot read its memory. " +
                    "Start Football Manager normally, or run this reader with the same permissions.");
                return 4;
            }
            ScanLog.Warn("No running fm.exe found — there is nothing to read.");
            SnapshotCapture.WriteError(
                $"{Product} cannot find a running Football Manager. Start the game, open your save, then scan again.");
            return 2;
        }

        ScanLog.Info($"{Product} reader v{ScanLog.Version} -> fm.exe (pid {fm.Id}, {fm.MainModule?.FileName})");
        TargetProcess game;
        try { game = TargetProcess.Open(fm); }
        catch (Win32Exception e) when (e.NativeErrorCode == 5)
        {
            ScanLog.Warn($"Opening fm.exe was denied: {e.Message}");
            SnapshotCapture.WriteError(
                $"Football Manager is running with elevated permissions, so {Product} cannot read its memory. " +
                "Start Football Manager normally, or run this reader with the same permissions.");
            return 4;
        }

        using (game)
        {
            try
            {
                var outcome = SnapshotCapture.TryDump(game);
                if (outcome == SnapshotCapture.DumpOutcome.Busy)
                {
                    ScanLog.Info("A scan is already running in another process — this request was skipped.");
                    return 3;
                }
                // 5: the scan failed but an earlier dump.json was kept (the app can still
                // browse stale data; the status file explains why the refresh failed).
                return outcome == SnapshotCapture.DumpOutcome.Done ? 0 : 5;
            }
            finally { SnapshotCapture.ReleaseScan(); }
        }
    }

    private static int ProbeShortlist()
    {
        using var fm = FindFm(out bool denied);
        if (fm == null)
        {
            Console.Error.WriteLine(denied ? "fm.exe could not be opened." : "No running fm.exe found.");
            return denied ? 4 : 2;
        }

        using (fm)
        using (var game = TargetProcess.Open(fm))
        {
            ShortlistProbe.Run(game);
            return 0;
        }
    }

    private static int ReadShortlist()
    {
        using var fm = FindFm(out bool denied);
        if (fm == null)
        {
            GameShortlistCapture.WriteError(
                denied
                    ? "Football Manager is running with elevated permissions, so the reader cannot read its memory."
                    : "Football Manager is not running.");
            return denied ? 4 : 2;
        }

        using (fm)
        {
            TargetProcess game;
            try { game = TargetProcess.Open(fm); }
            catch (Win32Exception e) when (e.NativeErrorCode == 5)
            {
                GameShortlistCapture.WriteError(
                    "Football Manager is running with elevated permissions, so the reader cannot read its memory.");
                return 4;
            }

            using (game)
            {
                return GameShortlistCapture.Run(game);
            }
        }
    }

    private static int ProbeRegions()
    {
        using var fm = FindFm(out bool denied);
        if (fm == null)
        {
            Console.Error.WriteLine(denied ? "fm.exe could not be opened." : "No running fm.exe found.");
            return denied ? 4 : 2;
        }

        using (fm)
        using (var game = TargetProcess.Open(fm))
        {
            var mem = new ProcessMemory(game);
            ulong readable = 0, scan = 0;
            foreach (var (_, size) in mem.ReadableRegions) readable += size;
            foreach (var (_, size) in mem.ScanRegions) scan += size;
            Console.WriteLine($"scan regions={mem.ScanRegions.Count} bytes={scan:N0}");
            Console.WriteLine($"readable regions={mem.ReadableRegions.Count} bytes={readable:N0}");
            Console.WriteLine("largest readable=" + string.Join(" ",
                mem.ReadableRegions.OrderByDescending(x => x.size).Take(20)
                    .Select(x => $"0x{x.start:X}+0x{x.size:X}")));
            return 0;
        }
    }

    /// <summary>
    /// The real Football Manager: an fm.exe with an fm_Data folder beside it (other
    /// programs are also named "fm"). If several are running, pick the newest one.
    /// </summary>
    private static Process FindFm(out bool denied)
    {
        Process best = null;
        denied = false;
        foreach (var p in Process.GetProcessesByName("fm"))
        {
            try
            {
                string exe = p.MainModule?.FileName;
                bool real = exe != null && Directory.Exists(Path.Combine(Path.GetDirectoryName(exe)!, "fm_Data"));
                if (real && (best == null || p.StartTime > best.StartTime)) { best?.Dispose(); best = p; continue; }
            }
            catch (Win32Exception) { denied = true; }   // elevated rights or another account
            catch { }
            p.Dispose();
        }
        if (best != null) denied = false;
        return best;
    }

    private static void Log(string level, string msg)
    {
        string line = $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} [{Environment.ProcessId}] {level} {msg}";
        Console.WriteLine(line);
        lock (LogLock)
        {
            try
            {
                var fi = new FileInfo(LogFile);
                if (fi.Exists && fi.Length > 1 << 20)
                {
                    var lines = File.ReadAllLines(LogFile);
                    File.WriteAllLines(LogFile, lines.Skip(lines.Length / 2), new UTF8Encoding(true));
                }
                File.AppendAllText(LogFile, line + Environment.NewLine, new UTF8Encoding(true));
            }
            catch { /* logging is best effort */ }
        }
    }
}
