namespace FM27MetaScout.ReaderApp;

/// <summary>
/// Reads the player vector owned by FM27's person-search session while the
/// Scouting > Shortlist screen is open. The vtable and vector layout below were
/// live-validated against the installed FM27 build; all UIDs are checked against
/// the verified person table before they are returned.
/// </summary>
internal static class GameShortlistCapture
{
    private const ulong PersonSearchSessionVtableRva = 0x5037708;
    private const int VectorStartOffset = 0x10;
    private const int VectorEndOffset = 0x18;
    private const int ChunkSize = 8 * 1024 * 1024;
    private const int MaxEntries = 500_000;

    private static readonly string OutDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "FM27MetaScout");
    private static readonly string OutputPath = Path.Combine(OutDir, "shortlist.json");

    private sealed class Candidate
    {
        public ulong Object;
        public ulong Start;
        public ulong End;
        public int ValidEntries;
        public HashSet<uint> Ids = new();
    }

    public static int Run(TargetProcess game)
    {
        Directory.CreateDirectory(OutDir);
        WriteState("scanning");

        try
        {
            var mem = new ProcessMemory(game);
            if (mem.GpBase == 0)
                return Fail("game_plugin.dll is not loaded. Open a saved game and try again.");

            if (!ValidatePinnedLayout(mem, out string layoutError))
                return Fail(layoutError);

            var personToUid = ReadValidatedPlayers(mem, out string playersError);
            if (personToUid == null)
                return Fail(playersError);

            var candidates = FindCandidates(mem, personToUid);
            if (candidates.Count != 1)
            {
                string reason = candidates.Count == 0
                    ? "The active FM27 shortlist session was not found. Keep Scouting > Shortlist open and try again."
                    : "More than one FM27 shortlist session matched; no IDs were imported because the result was ambiguous.";
                return Fail(reason);
            }

            Candidate candidate = candidates[0];
            var ids = candidate.Ids.OrderBy(x => x).ToArray();
            if (ids.Length == 0 || candidate.ValidEntries != (int)((candidate.End - candidate.Start) / 8))
                return Fail("The FM27 shortlist vector contained unvalidated entries; no IDs were imported.");

            WriteDone(ids, mem.GameVersionInfo().version);
            return 0;
        }
        catch (Exception e)
        {
            return Fail("Shortlist read failed: " + e.Message);
        }
    }

    public static void WriteError(string message)
    {
        Directory.CreateDirectory(OutDir);
        WriteJson($"{{\"state\":\"error\",\"error\":\"{JsonEscape(message)}\"}}");
    }

    private static bool ValidatePinnedLayout(ProcessMemory mem, out string error)
    {
        error = null;
        ulong vtable = mem.GpBase + PersonSearchSessionVtableRva;
        if (!mem.InGp(vtable))
        {
            error = "The installed FM27 game_plugin.dll is smaller than the verified shortlist layout.";
            return false;
        }

        ulong col = mem.Ptr(vtable - 8);
        if (!mem.InGp(col))
        {
            error = "FM27 shortlist RTTI validation failed; no IDs were imported.";
            return false;
        }

        uint typeRva = mem.U32(col + 0x0C);
        if (typeRva == 0 || typeRva >= mem.GpEnd - mem.GpBase)
        {
            error = "FM27 shortlist type validation failed; no IDs were imported.";
            return false;
        }

        string typeName = mem.CStr(mem.GpBase + typeRva + 0x10, 96) ?? "";
        if (!string.Equals(typeName, ".?AVPERSON_SEARCH_EDIT_SESSION@@", StringComparison.Ordinal))
        {
            error = "FM27 shortlist class validation failed; this game build is not verified.";
            return false;
        }

        return true;
    }

    private static Dictionary<ulong, uint> ReadValidatedPlayers(
        ProcessMemory mem,
        out string error)
    {
        error = null;
        var finder = new PersonTableFinder(mem, MemoryLayout.Current);
        PersonTable table;
        try { table = finder.Find(); }
        catch (Exception e)
        {
            error = "Player table validation failed: " + e.Message;
            return null;
        }

        if (table == null)
        {
            error = "FM27 player table was not verified; no shortlist IDs were imported.";
            return null;
        }

        var players = new Dictionary<ulong, uint>(table.Pointers.Count * 2);
        foreach (ulong person in table.Pointers)
        {
            ulong vtable = mem.Ptr(person);
            int offset = mem.DynamicOffsetFromVtable(vtable);
            if (offset != 0x288 && offset != 0x380) continue;

            uint uid = mem.U32(person + 0x0C);
            if (uid == 0 || uid == 0xFFFFFFFF) continue;

            ulong playerBase = person - (ulong)offset;
            ushort ca = mem.U16(playerBase + 0x264);
            ushort pa = mem.U16(playerBase + 0x266);
            if (ca is < 1 or > 200 || pa is < 1 or > 200) continue;

            players[person] = uid;
            // FM27 UI vectors can point at the player block rather than the
            // person part. Accept both only after the same CA/PA validation.
            players[playerBase] = uid;
        }

        if (players.Count < 1000)
        {
            error = $"Only {players.Count:N0} player pointers passed validation; no shortlist IDs were imported.";
            return null;
        }
        return players;
    }

    private static List<Candidate> FindCandidates(
        ProcessMemory mem,
        Dictionary<ulong, uint> personToUid)
    {
        ulong expectedVtable = mem.GpBase + PersonSearchSessionVtableRva;
        byte[] needle = BitConverter.GetBytes(expectedVtable);
        var candidates = new Dictionary<string, Candidate>(StringComparer.Ordinal);
        var buffer = new byte[ChunkSize];

        bool IsReadable(ulong address) =>
            mem.ReadableRegions.Any(x => address >= x.start && address < x.start + x.size);

        foreach (var (region, size) in mem.ReadableRegions)
        {
            for (ulong done = 0; done < size;)
            {
                int want = (int)Math.Min((ulong)buffer.Length, size - done);
                if (!mem.ReadBlock(region + done, buffer, want))
                {
                    done += (ulong)want;
                    continue;
                }

                int from = 0;
                while (from <= want - needle.Length)
                {
                    int hit = buffer.AsSpan(from, want - from).IndexOf(needle);
                    if (hit < 0) break;

                    int index = from + hit;
                    ulong obj = region + done + (ulong)index;
                    if ((obj & 7) == 0)
                    {
                        ulong start = mem.Ptr(obj + VectorStartOffset);
                        ulong end = mem.Ptr(obj + VectorEndOffset);
                        if (end > start && (end - start) % 8 == 0 &&
                            (end - start) / 8 <= MaxEntries &&
                            IsReadable(start) && IsReadable(end - 8))
                        {
                            var candidate = ReadCandidate(mem, obj, start, end, personToUid);
                            if (candidate.ValidEntries == (int)((end - start) / 8))
                            {
                                string key = $"{start:X}/{end:X}";
                                candidates.TryAdd(key, candidate);
                            }
                        }
                    }
                    from = index + 1;
                }

                // Keep the vtable pointer itself inside the next window too.
                done += (ulong)Math.Max(8, want - needle.Length);
            }
        }

        return candidates.Values.ToList();
    }

    private static Candidate ReadCandidate(
        ProcessMemory mem,
        ulong obj,
        ulong start,
        ulong end,
        Dictionary<ulong, uint> personToUid)
    {
        var result = new Candidate { Object = obj, Start = start, End = end };
        ulong count = (end - start) / 8;
        for (ulong i = 0; i < count; i++)
        {
            ulong entry = mem.Ptr(start + i * 8);
            if (personToUid.TryGetValue(entry, out uint uid))
            {
                result.ValidEntries++;
                result.Ids.Add(uid);
                continue;
            }

            // Keep the wrapper path narrow and read-only. It is only accepted
            // when the pointed-to address is already a validated player part.
            bool found = false;
            for (int offset = 0; offset <= 0x100; offset += 8)
            {
                ulong wrapped = mem.Ptr(entry + (ulong)offset);
                if (!personToUid.TryGetValue(wrapped, out uid)) continue;
                result.ValidEntries++;
                result.Ids.Add(uid);
                found = true;
                break;
            }
            if (found) continue;

            for (int offset = 8; offset <= 0x100; offset += 8)
            {
                ulong wrapped = unchecked(entry - (ulong)offset);
                if (!personToUid.TryGetValue(wrapped, out uid)) continue;
                result.ValidEntries++;
                result.Ids.Add(uid);
                break;
            }
        }
        return result;
    }

    private static void WriteState(string state) =>
        WriteJson($"{{\"state\":\"{state}\"}}");

    private static void WriteDone(IEnumerable<uint> ids, string version)
    {
        string idText = string.Join(',', ids);
        WriteJson($"{{\"state\":\"done\",\"gameShortlist\":[{idText}],\"ids\":[{idText}],\"count\":{ids.Count()},\"gameVersion\":\"{JsonEscape(version)}\"}}");
    }

    private static int Fail(string message)
    {
        WriteError(message);
        return 5;
    }

    private static void WriteJson(string json)
    {
        string tmp = OutputPath + $".{Environment.ProcessId}.tmp";
        File.WriteAllText(tmp, json);
        File.Move(tmp, OutputPath, true);
    }

    private static string JsonEscape(string value) =>
        (value ?? "")
            .Replace("\\", "\\\\")
            .Replace("\"", "\\\"")
            .Replace("\r", " ")
            .Replace("\n", " ");
}
