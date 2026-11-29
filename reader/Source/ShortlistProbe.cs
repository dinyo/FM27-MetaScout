using System.Text;

namespace FM27MetaScout.ReaderApp;

/// <summary>
/// Temporary read-only diagnostics for identifying FM27 list vectors.
/// It deliberately does not write any game memory.
/// </summary>
internal static class ShortlistProbe
{
    private const ulong PlayerListRootRva = 0x587B8B8;
    private const int ChunkSize = 32 * 1024 * 1024;
    private static readonly int[] VectorOffsets =
        Enumerable.Range(1, 32).Select(x => x * 8).ToArray();
    private static readonly HashSet<uint> TargetIds = new()
        { 85140178, 29221846, 28106491, 18026122 };

    private sealed class CandidateRun
    {
        public ulong Start;
        public int Count;
        public readonly List<uint> Ids = new();
    }

    private sealed class CandidateVector
    {
        public ulong Object;
        public ulong Vtable;
        public ulong Start;
        public ulong End;
        public int Offset;
        public int Sample;
        public int Valid;
        public readonly HashSet<uint> Ids = new();
    }

    public static void Run(TargetProcess game)
    {
        var mem = new ProcessMemory(game);
        var log = new StringBuilder();
        log.AppendLine($"game_plugin=0x{mem.GpBase:X}-0x{mem.GpEnd:X}");
        log.AppendLine($"scan regions={mem.ScanRegions.Count} readable regions={mem.ReadableRegions.Count}");
        log.AppendLine($"readable bytes={mem.ReadableRegions.Aggregate(0UL, (sum, x) => sum + x.size):N0}");
        Console.WriteLine(log.ToString());

        ulong root = mem.GpBase + PlayerListRootRva;
        ulong begin = mem.Ptr(root);
        ulong end = mem.Ptr(root + 8);
        ulong count = end >= begin && (end - begin) % 8 == 0 ? (end - begin) / 8 : 0;
        log.AppendLine($"player-list root=0x{root:X} begin=0x{begin:X} end=0x{end:X} count={count}");
        log.AppendLine($"player-list readable={mem.Ptr(begin) != 0} in-scan={mem.ScanRegions.Any(x => begin >= x.start && begin < x.start + x.size)}");

        var players = new Dictionary<ulong, uint>();
        if (count > 0 && count <= 2_000_000)
        {
            for (ulong p = begin, n = 0; p < end && n < 12; p += 8, n++)
            {
                ulong person = mem.Ptr(p);
                int offset = mem.DynamicOffsetFromVtable(mem.Ptr(person));
                log.AppendLine($"entry[{n}] person=0x{person:X} vt=0x{mem.Ptr(person):X} offset=0x{offset:X} uid={mem.U32(person + 0x0C)}");
            }
            for (ulong p = begin; p < end; p += 8)
            {
                ulong person = mem.Ptr(p);
                int offset = mem.DynamicOffsetFromVtable(mem.Ptr(person));
                if (offset != 0x288 && offset != 0x380) continue;
                uint uid = mem.U32(person + 0x0C);
                ushort ca = mem.U16(person - (ulong)offset + 0x264);
                ushort pa = mem.U16(person - (ulong)offset + 0x266);
                    if (uid != 0 && uid != 0xFFFFFFFF && ca is >= 1 and <= 200 && pa is >= 1 and <= 200)
                {
                    players[person] = uid;
                    players[person + 0x140] = uid;
                }
            }
        }
        if (players.Count == 0)
        {
            var finder = new PersonTableFinder(mem, MemoryLayout.Current);
            var table = finder.Find();
            log.AppendLine($"person-table={table?.Summary ?? "not found"}");
            if (table != null)
                foreach (ulong person in table.Pointers)
                {
                    int offset = mem.DynamicOffsetFromVtable(mem.Ptr(person));
                    if (offset != 0x288 && offset != 0x380) continue;
                    uint uid = mem.U32(person + 0x0C);
                    ushort ca = mem.U16(person - (ulong)offset + 0x264);
                    ushort pa = mem.U16(person - (ulong)offset + 0x266);
                    if (uid != 0 && uid != 0xFFFFFFFF && ca is >= 1 and <= 200 && pa is >= 1 and <= 200)
                    {
                        players[person] = uid;
                        players[person + 0x140] = uid;
                    }
                }
            if (table != null)
            {
                var persons = new Dictionary<ulong, uint>();
                foreach (ulong person in table.Pointers)
                {
                    uint uid = mem.U32(person + 0x0C);
                    if (uid != 0 && uid != 0xFFFFFFFF) persons[person] = uid;
                }
                var personParts = new Dictionary<ulong, (uint uid, int offset)>();
                foreach (var (person, uid) in persons)
                    for (int off = 0; off <= 0x300; off += 8)
                        personParts.TryAdd(person + (ulong)off, (uid, off));
                for (ulong p = begin, n = 0; p < end && n < 12; p += 8, n++)
                {
                    ulong entry = mem.Ptr(p);
                    var refs = new List<string>();
                    var words = new List<string>();
                    for (int off = 0; off <= 0x100; off += 8)
                    {
                        ulong q = mem.Ptr(entry + (ulong)off);
                        if (persons.TryGetValue(q, out uint uid))
                            refs.Add($"+0x{off:X}=0x{q:X}/{uid}");
                        if (personParts.TryGetValue(entry, out var part))
                            refs.Add($"entry=person+0x{part.offset:X}/{part.uid}");
                        if (n == 0 && q != 0) words.Add($"+0x{off:X}=0x{q:X}");
                    }
                    log.AppendLine($"entry[{n}] person-refs={string.Join(' ', refs)}");
                    if (n == 0) log.AppendLine($"entry[0] words={string.Join(' ', words)}");
                }
                foreach (var target in TargetIds)
                {
                    var hit = persons.FirstOrDefault(x => x.Value == target);
                    if (hit.Key == 0) continue;
                    int offset = mem.DynamicOffsetFromVtable(mem.Ptr(hit.Key));
                    ulong playerBase = hit.Key - (ulong)Math.Max(0, offset);
                    var words = new List<string>();
                    for (int off = -0x20; off <= 0x300; off += 8)
                    {
                        ulong q = mem.Ptr(unchecked(hit.Key + (ulong)off));
                        if (q != 0) words.Add($"{(off < 0 ? "-" : "+0x")}{Math.Abs(off):X}=0x{q:X}");
                    }
                    log.AppendLine($"target[{target}] person=0x{hit.Key:X} offset=0x{offset:X} base=0x{playerBase:X} words={string.Join(' ', words)}");
                }
            }
        }
        log.AppendLine($"validated player pointers={players.Count:N0}");
        int rootMapped = 0;
        for (ulong p = begin; p < end; p += 8)
            if (players.ContainsKey(mem.Ptr(p))) rootMapped++;
        log.AppendLine($"player-list mapped entries={rootMapped:N0}");
        if (players.Count == 0)
        {
            Write(log);
            return;
        }

        var runs = new Dictionary<ulong, CandidateRun>();
        var buf = new byte[ChunkSize];
        foreach (var (region, size) in mem.ScanRegions)
        {
            ulong lastAddress = 0;
            CandidateRun current = null;
            for (ulong done = 0; done < size;)
            {
                int want = (int)Math.Min((ulong)buf.Length, size - done);
                if (!mem.ReadBlock(region + done, buf, want))
                {
                    FinishRun(runs, current);
                    current = null;
                    done += (ulong)want;
                    continue;
                }

                for (int i = 0; i + 8 <= want; i += 8)
                {
                    ulong address = region + done + (ulong)i;
                    ulong person = BitConverter.ToUInt64(buf, i);
                    if (!players.TryGetValue(person, out uint uid))
                    {
                        FinishRun(runs, current);
                        current = null;
                        continue;
                    }

                    if (current == null || address != lastAddress + 8)
                    {
                        FinishRun(runs, current);
                        current = new CandidateRun { Start = address };
                    }
                    current.Count++;
                    if (current.Ids.Count < 64) current.Ids.Add(uid);
                    lastAddress = address;
                }
                done += (ulong)want;
            }
            FinishRun(runs, current);
        }

        log.AppendLine($"direct-player runs={runs.Count:N0}");
        foreach (var run in runs.Values
                     .Where(x => x.Count is >= 3 and <= 2_000)
                     .OrderByDescending(x => x.Count)
                     .Take(100))
            log.AppendLine($"run start=0x{run.Start:X} count={run.Count} ids={string.Join(',', run.Ids)}");
        foreach (var run in runs.Values
                     .Where(x => x.Count is >= 3 and <= 2_000 && x.Ids.Any(TargetIds.Contains))
                     .OrderByDescending(x => x.Ids.Count(TargetIds.Contains))
                     .ThenBy(x => x.Count)
                     .Take(30))
            log.AppendLine($"target run start=0x{run.Start:X} count={run.Count} hits={run.Ids.Count(TargetIds.Contains)} ids={string.Join(',', run.Ids)}");
        var shortlistVtables = FindShortlistRtti(
            mem, log, ".?AVPERSON_SEARCH_EDIT_SESSION@@");
        shortlistVtables.AddRange(FindShortlistRtti(
            mem, log, ".?AVSHORTLIST_MANAGER@@"));
        FindShortlistObjects(mem, players, shortlistVtables, log);
        FindVectorHeaders(mem, runs, log);
        FindModuleVectors(mem, players, log);
        Write(log);
    }

    private static List<(ulong vtable, int objectOffset)> FindShortlistRtti(
        ProcessMemory mem,
        StringBuilder log,
        string typeName)
    {
        var result = new List<(ulong vtable, int objectOffset)>();
        byte[] image = mem.GpImage;
        if (image == null)
        {
            log.AppendLine("shortlist RTTI=unavailable (image cache disabled)");
            return result;
        }

        byte[] name = Encoding.ASCII.GetBytes(typeName);
        int nameOffset = image.AsSpan().IndexOf(name);
        if (nameOffset < 0x10)
        {
            log.AppendLine($"shortlist RTTI {typeName} descriptor not found");
            return result;
        }

        uint typeDescriptorRva = checked((uint)(nameOffset - 0x10));
        byte[] typeRef = BitConverter.GetBytes(typeDescriptorRva);
        var matches = new List<string>();
        for (int from = 0; from <= image.Length - typeRef.Length;)
        {
            int hit = image.AsSpan(from).IndexOf(typeRef);
            if (hit < 0) break;
            int typeRefOffset = from + hit;
            int colOffset = typeRefOffset - 0x0C;
            int vtableOffset = colOffset + 0x08;
            if (colOffset >= 0 && vtableOffset >= 0 &&
                colOffset + 0x18 <= image.Length &&
                BitConverter.ToInt32(image, colOffset) == 1)
            {
                int objectOffset = BitConverter.ToInt32(image, colOffset + 4);
                uint hierarchyRva = BitConverter.ToUInt32(image, colOffset + 0x10);
                if (hierarchyRva < image.Length)
                {
                    // On x64 MSVC the complete-object locator is stored in the
                    // negative slot immediately before the vtable:
                    //
                    //   [vtable - 8] = absolute address of COL
                    //
                    // The COL itself is not the vtable.  Treating col+8 as the
                    // vtable produces the RTTI bytes seen in the old probe output
                    // and can never find a live shortlist object.
                    ulong colAddress = mem.GpBase + (ulong)colOffset;
                    byte[] colRef = BitConverter.GetBytes(colAddress);
                    var vtableRvas = new List<int>();
                    for (int refFrom = 0; refFrom <= image.Length - colRef.Length;)
                    {
                        int refHit = image.AsSpan(refFrom).IndexOf(colRef);
                        if (refHit < 0) break;
                        int slotOffset = refFrom + refHit;
                        int candidateVtable = slotOffset + 8;
                        if (candidateVtable < image.Length &&
                            !vtableRvas.Contains(candidateVtable))
                            vtableRvas.Add(candidateVtable);
                        refFrom = slotOffset + 1;
                    }

                    matches.Add($"colRva=0x{colOffset:X} objectOffset=0x{objectOffset:X} " +
                                $"vtableRvas={string.Join(',', vtableRvas.Select(x => $"0x{x:X}"))}");
                    foreach (int candidateVtable in vtableRvas)
                    {
                        result.Add((mem.GpBase + (ulong)candidateVtable, objectOffset));
                    }
                }
            }
            from = typeRefOffset + 1;
        }

        log.AppendLine($"shortlist RTTI {typeName} typeRva=0x{typeDescriptorRva:X} matches={matches.Count:N0}");
        foreach (string match in matches.Take(50)) log.AppendLine("shortlist RTTI " + typeName + " " + match);
        return result;
    }

    private static void FindShortlistObjects(
        ProcessMemory mem,
        Dictionary<ulong, uint> players,
        List<(ulong vtable, int objectOffset)> vtables,
        StringBuilder log)
    {
        if (vtables.Count == 0)
        {
            log.AppendLine("shortlist objects=0 (no RTTI vtable)");
            return;
        }

        bool InReadable(ulong address) =>
            mem.ReadableRegions.Any(x => address >= x.start && address < x.start + x.size);

        var needles = vtables
            .Select(x => (x.vtable, bytes: BitConverter.GetBytes(x.vtable), x.objectOffset))
            .ToList();
        var found = new Dictionary<string, string>(StringComparer.Ordinal);
        var buf = new byte[ChunkSize];
        foreach (var (region, size) in mem.ReadableRegions)
        {
            for (ulong done = 0; done < size;)
            {
                int want = (int)Math.Min((ulong)buf.Length, size - done);
                if (!mem.ReadBlock(region + done, buf, want))
                {
                    done += (ulong)want;
                    continue;
                }

                foreach (var needle in needles)
                {
                    int from = 0;
                    while (from <= want - needle.bytes.Length)
                    {
                        int hit = buf.AsSpan(from, want - from).IndexOf(needle.bytes);
                        if (hit < 0) break;
                        int i = from + hit;
                        ulong subobject = region + done + (ulong)i;
                        if ((subobject & 7) == 0)
                        {
                            ulong obj = needle.objectOffset >= 0 &&
                                        subobject >= (ulong)needle.objectOffset
                                ? subobject - (ulong)needle.objectOffset
                                : subobject;
                            for (int offset = 0x08; offset <= 0x100; offset += 8)
                            {
                                ulong start = mem.Ptr(obj + (ulong)offset);
                                ulong end = mem.Ptr(obj + (ulong)offset + 8);
                                if (end < start || (end - start) % 8 != 0) continue;
                                ulong count = (end - start) / 8;
                                if (count > 500_000) continue;
                                if (count > 0 && (!InReadable(start) || !InReadable(end - 8))) continue;

                                int sample = (int)Math.Min(count, 64);
                                int valid = 0;
                                var ids = new HashSet<uint>();
                                for (int n = 0; n < sample; n++)
                                {
                                    ulong entry = mem.Ptr(start + (ulong)n * 8);
                                    if (players.TryGetValue(entry, out uint uid))
                                    {
                                        valid++;
                                        ids.Add(uid);
                                        continue;
                                    }
                                    for (int wrapper = 0; wrapper <= 0x80; wrapper += 8)
                                    {
                                        ulong p = mem.Ptr(entry + (ulong)wrapper);
                                        if (!players.TryGetValue(p, out uid)) continue;
                                        valid++;
                                        ids.Add(uid);
                                        break;
                                    }
                                }
                                if (count > 0 && (valid < Math.Min(sample, 3) || valid * 2 < sample)) continue;
                                string key = $"{obj:X}/{offset:X}/{start:X}/{end:X}";
                                found[key] = $"shortlist object=0x{obj:X} subobject=0x{subobject:X} " +
                                             $"vtable=0x{needle.vtable:X} vectorOffset=0x{offset:X} " +
                                             $"vector=0x{start:X}-0x{end:X} count={count} valid={valid}/{sample} " +
                                             $"ids={string.Join(',', ids)}";
                            }
                        }
                        from = i + 1;
                    }
                }

                done += (ulong)Math.Max(8, want - 0x40);
            }
        }

        log.AppendLine($"shortlist objects={found.Count:N0}");
        foreach (string line in found.Values.Take(200)) log.AppendLine(line);
    }

    private static void FindVectorHeaders(ProcessMemory mem, Dictionary<ulong, CandidateRun> runs, StringBuilder log)
    {
        var vectors = runs.Values
            .Where(x => x.Count >= 3 && x.Count <= 2_000)
            .ToDictionary(x => x.Start);
        if (vectors.Count == 0) return;

        var found = new Dictionary<string, string>(StringComparer.Ordinal);
        var stats = new Dictionary<ulong, Dictionary<ulong, int>>();
        var buf = new byte[ChunkSize];
        // The header may be a mapped/read-only UI object while the vector itself
        // points into the private player heap.  The old probe only searched
        // ScanRegions, which silently excluded exactly that FM26-style layout.
        foreach (var (region, size) in mem.ReadableRegions)
        {
            for (ulong done = 0; done < size;)
            {
                int want = (int)Math.Min((ulong)buf.Length, size - done);
                if (!mem.ReadBlock(region + done, buf, want))
                {
                    done += (ulong)want;
                    continue;
                }

                for (int i = 0; i + 8 <= want; i += 8)
                {
                    ulong vectorStart = BitConverter.ToUInt64(buf, i);
                    if (!vectors.TryGetValue(vectorStart, out var run)) continue;
                    ulong address = region + done + (ulong)i;
                    foreach (int offset in VectorOffsets)
                    {
                        if (address < (ulong)offset) continue;
                        ulong obj = address - (ulong)offset;
                        ulong vectorEnd = mem.Ptr(address + 8);
                        if (vectorEnd != vectorStart + (ulong)run.Count * 8) continue;
                        ulong vtable = mem.Ptr(obj);
                        if (!mem.InGp(vtable) && !mem.InGa(vtable)) continue;
                        if (!stats.TryGetValue(vtable, out var byCount))
                            stats[vtable] = byCount = new Dictionary<ulong, int>();
                        ulong runCount = (ulong)run.Count;
                        byCount[runCount] = byCount.GetValueOrDefault(runCount) + 1;
                        string key = $"0x{obj:X}/+0x{offset:X}";
                        found.TryAdd(key,
                            $"header obj=0x{obj:X} vector=0x{vectorStart:X}-0x{vectorEnd:X} count={run.Count} " +
                            $"vtable=0x{vtable:X} ids={string.Join(',', run.Ids)}");
                    }
                }
                done += (ulong)want;
            }
        }

        log.AppendLine($"vector headers={found.Count:N0}");
        foreach (var vtable in stats.OrderByDescending(x => x.Value.Values.Sum()))
        {
            var sizes = vtable.Value
                .OrderByDescending(x => x.Value)
                .Take(20)
                .Select(x => $"{x.Key}x{x.Value}");
            ulong meta = mem.Ptr(vtable.Key - 8);
            uint typeDescriptorRva = mem.U32(meta + 0x0C);
            string typeName = typeDescriptorRva < (uint)(mem.GpImage?.Length ?? 0)
                ? mem.CStr(mem.GpBase + typeDescriptorRva + 0x10, 128) ?? ""
                : "";
            var metaWords = new List<string>();
            for (int off = 0; off < 0x40; off += 8)
                metaWords.Add($"+0x{off:X}=0x{mem.Ptr(meta + (ulong)off):X}");
            var vtWords = new List<string>();
            for (int off = 0; off < 0x80; off += 8)
            {
                ulong fn = mem.Ptr(vtable.Key + (ulong)off);
                vtWords.Add($"0x{fn:X}");
            }
            log.AppendLine($"vector stats vt=0x{vtable.Key:X} total={vtable.Value.Values.Sum():N0} meta=0x{meta:X} " +
                           $"type=0x{typeDescriptorRva:X}:{typeName} metaWords={string.Join(' ', metaWords)} vtWords={string.Join(' ', vtWords)} " +
                           $"sizes={string.Join(' ', sizes)}");
        }
        var vtableCounts = found.Values
            .Select(x => x.Split("vtable=", StringSplitOptions.None).Last().Split(' ', 2)[0])
            .GroupBy(x => x)
            .OrderByDescending(x => x.Count())
            .Take(20);
        log.AppendLine($"vector vtables={string.Join(' ', vtableCounts.Select(x => $"{x.Key}:{x.Count()}"))}");
        var vectorOffsets = vtableCounts.Select(x =>
        {
            ulong vt = Convert.ToUInt64(x.Key[2..], 16);
            return $"{x.Key}:0x{mem.DynamicOffsetFromVtable(vt):X}";
        });
        log.AppendLine($"vector vtable offsets={string.Join(' ', vectorOffsets)}");
        foreach (string line in found.Values.Take(200)) log.AppendLine(line);
        foreach (string line in found.Values.Where(x => TargetIds.Any(id => x.Contains(id.ToString(), StringComparison.Ordinal)))
                     .Take(100))
            log.AppendLine("target " + line);
    }

    private static void FindModuleVectors(ProcessMemory mem, Dictionary<ulong, uint> players, StringBuilder log)
    {
        byte[] image = mem.GpImage;
        if (image == null)
        {
            log.AppendLine("module vectors=unavailable (image cache disabled)");
            return;
        }

        var found = new List<string>();
        for (int i = 0; i + 16 <= image.Length; i += 8)
        {
            ulong start = BitConverter.ToUInt64(image, i);
            ulong end = BitConverter.ToUInt64(image, i + 8);
            if (start < 0x100000 || end <= start || (end - start) % 8 != 0) continue;
            ulong count = (end - start) / 8;
            if (count > 500_000) continue;
            int sample = (int)Math.Min(count, 32);
            int valid = 0;
            var sampleIds = new List<uint>();
            for (int n = 0; n < sample; n++)
            {
                ulong entry = mem.Ptr(start + (ulong)n * 8);
                if (players.TryGetValue(entry, out uint uid))
                {
                    valid++;
                    sampleIds.Add(uid);
                }
            }
            if (valid < Math.Min(sample, 8) || valid * 10 < sample * 8) continue;
            found.Add($"module vector rva=0x{i:X} start=0x{start:X} count={count} sample={valid}/{sample} ids={string.Join(',', sampleIds)}");
        }
        log.AppendLine($"module vectors={found.Count:N0}");
        foreach (string line in found.Take(200)) log.AppendLine(line);
        foreach (string line in found.Where(x => TargetIds.Any(id => x.Contains(id.ToString(), StringComparison.Ordinal)))
                     .Take(100))
            log.AppendLine("module target " + line);
    }

    private static void FindWrappedVectors(ProcessMemory mem, Dictionary<ulong, uint> players, StringBuilder log)
    {
        bool InScan(ulong address) =>
            mem.ReadableRegions.Any(x => address >= x.start && address < x.start + x.size);

        var found = new Dictionary<string, CandidateVector>(StringComparer.Ordinal);
        var buf = new byte[ChunkSize];
        foreach (var (region, size) in mem.ReadableRegions)
        {
            for (ulong done = 0; done < size;)
            {
                int want = (int)Math.Min((ulong)buf.Length, size - done);
                if (!mem.ReadBlock(region + done, buf, want))
                {
                    done += (ulong)want;
                    continue;
                }

                for (int i = 0; i + 0x58 <= want; i += 8)
                {
                    ulong vt = BitConverter.ToUInt64(buf, i);
                    if (!mem.InGp(vt) && !mem.InGa(vt)) continue;
                    ulong obj = region + done + (ulong)i;
                    foreach (int offset in VectorOffsets)
                    {
                        if (i + offset + 16 > want) continue;
                        ulong start = BitConverter.ToUInt64(buf, i + offset);
                        ulong end = BitConverter.ToUInt64(buf, i + offset + 8);
                        if (start < 0x100000 || end <= start || (end - start) % 8 != 0) continue;
                        ulong count = (end - start) / 8;
                        if (count is < 3 or > 20_000 || !InScan(start) || !InScan(end - 8)) continue;

                        int sample = (int)Math.Min(count, 64);
                        int valid = 0;
                        var ids = new HashSet<uint>();
                        for (int n = 0; n < sample; n++)
                        {
                            ulong entry = mem.Ptr(start + (ulong)n * 8);
                            if (entry == 0) continue;
                            if (players.TryGetValue(entry, out uint uid))
                            {
                                valid++;
                                ids.Add(uid);
                                continue;
                            }
                            bool hit = false;
                            for (int wrapper = 0; wrapper <= 0x100; wrapper += 8)
                            {
                                ulong p = mem.Ptr(entry + (ulong)wrapper);
                                if (!players.TryGetValue(p, out uid)) continue;
                                valid++;
                                ids.Add(uid);
                                hit = true;
                                break;
                            }
                            if (!hit)
                            {
                                for (int wrapper = 0; wrapper <= 0x100; wrapper += 8)
                                {
                                    ulong p = unchecked(entry - (ulong)wrapper);
                                    if (!players.TryGetValue(p, out uid)) continue;
                                    valid++;
                                    ids.Add(uid);
                                    break;
                                }
                            }
                        }
                        if (valid < Math.Min(sample, 3) || valid * 2 < sample) continue;
                        string key = $"{obj:X}/{start:X}/{end:X}/{offset:X}";
                        found[key] = new CandidateVector
                        {
                            Object = obj,
                            Vtable = vt,
                            Start = start,
                            End = end,
                            Offset = offset,
                            Sample = sample,
                            Valid = valid,
                        };
                        found[key].Ids.UnionWith(ids);
                    }
                }

                done += (ulong)Math.Max(8, want - 0x58);
            }
        }

        log.AppendLine($"wrapped vectors={found.Count:N0}");
        foreach (var group in found.Values.GroupBy(x => x.Vtable).OrderByDescending(x => x.Count()))
        {
            log.AppendLine($"wrapped stats vt=0x{group.Key:X} total={group.Count():N0} " +
                           $"counts={string.Join(' ', group.GroupBy(x => (x.End - x.Start) / 8).OrderByDescending(x => x.Count()).Take(20).Select(x => $"{x.Key}x{x.Count()}"))}");
        }
        foreach (var item in found.Values
                     .OrderByDescending(x => x.Valid * 1000 / Math.Max(1, x.Sample))
                     .ThenBy(x => x.End - x.Start)
                     .Take(300))
            log.AppendLine($"wrapped obj=0x{item.Object:X} vt=0x{item.Vtable:X} off=0x{item.Offset:X} " +
                           $"vector=0x{item.Start:X}-0x{item.End:X} count={(item.End - item.Start) / 8} " +
                           $"valid={item.Valid}/{item.Sample} ids={string.Join(',', item.Ids)}");
    }

    private static void FinishRun(Dictionary<ulong, CandidateRun> runs, CandidateRun run)
    {
        if (run == null || run.Count < 3) return;
        if (!runs.TryGetValue(run.Start, out var previous) || previous.Count < run.Count)
            runs[run.Start] = run;
    }

    private static void Write(StringBuilder text)
    {
        Console.WriteLine(text.ToString());
        try
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "FM27MetaScout");
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, "shortlist-probe.txt"), text.ToString());
        }
        catch { }
    }
}
