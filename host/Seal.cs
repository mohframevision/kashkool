using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text;

/// Files locked with a password: AES-256-GCM in blocks of 1 MB, so a film of any size passes through little memory.
/// A file is: mark, salt of the password, salt of this file, then the blocks, each with its own proof. A file cut short does not open.
static class Seal
{
    public record Key(byte[] Salt, byte[] Bytes);
    const int Block = 1 << 20, Tag = 16, SaltLen = 16, FileSalt = 32;
    static readonly byte[] Mark = "KASHK-1\n"u8.ToArray();
    static int Head => Mark.Length + SaltLen + FileSalt;

    public static Key Derive(string password, byte[]? salt = null)
    {
        salt ??= RandomNumberGenerator.GetBytes(SaltLen);
        return new(salt, Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password.Normalize()), salt, 600_000, HashAlgorithmName.SHA256, 32));
    }
    public static long Length(long plain) => Head + plain + Tag * Math.Max(1, (plain + Block - 1) / Block);
    public static byte[] SaltOf(string file)
    {
        using var f = File.OpenRead(file);
        var b = new byte[Head];
        f.ReadExactly(b);
        return b.AsSpan(0, Mark.Length).SequenceEqual(Mark) ? b[Mark.Length..(Mark.Length + SaltLen)] : throw new InvalidDataException("not a locked file");
    }
    public static bool Opens(string file, Key key)
    {
        try { using var f = File.OpenRead(file); Open(f, Stream.Null, [key], true); return true; } catch (CryptographicException) { return false; }
    }

    // The number of the block and whether it is the last are part of its proof: none can be moved, dropped or added.
    static byte[] Nonce(long n, bool last) { var b = new byte[12]; BitConverter.TryWriteBytes(b, n); b[11] = last ? (byte)1 : (byte)0; return b; }
    static AesGcm Cipher(Key key, byte[] fileSalt) => new(HKDF.DeriveKey(HashAlgorithmName.SHA256, key.Bytes, 32, fileSalt), Tag);

    public static void Lock(Stream from, Stream to, Key key)
    {
        var salt = RandomNumberGenerator.GetBytes(FileSalt);
        to.Write(Mark); to.Write(key.Salt); to.Write(salt);
        using var aes = Cipher(key, salt);
        byte[] now = new byte[Block], next = new byte[Block], sealedUp = new byte[Block], tag = new byte[Tag];
        var have = from.ReadAtLeast(now, Block, false);
        for (long n = 0; ; n++)
        {
            var more = have < Block ? 0 : from.ReadAtLeast(next, Block, false);
            aes.Encrypt(Nonce(n, more == 0), now.AsSpan(0, have), sealedUp.AsSpan(0, have), tag);
            to.Write(sealedUp, 0, have); to.Write(tag);
            if (more == 0) return;
            (now, next, have) = (next, now, more);
        }
    }
    /// Opens with whichever of the keys the file was locked with.
    public static void Open(Stream from, Stream to, Key[] keys, bool firstOnly = false)
    {
        var head = new byte[Head];
        from.ReadExactly(head);
        if (!head.AsSpan(0, Mark.Length).SequenceEqual(Mark)) throw new InvalidDataException("not a locked file");
        var key = keys.FirstOrDefault(k => head.AsSpan(Mark.Length, SaltLen).SequenceEqual(k.Salt)) ?? throw new CryptographicException("another password");
        using var aes = Cipher(key, head[^FileSalt..]);
        byte[] now = new byte[Block + Tag], next = new byte[Block + Tag], plain = new byte[Block];
        var have = from.ReadAtLeast(now, now.Length, false);
        for (long n = 0; ; n++)
        {
            if (have < Tag) throw new InvalidDataException("cut short");
            var more = have < now.Length ? 0 : from.ReadAtLeast(next, next.Length, false);
            aes.Decrypt(Nonce(n, more == 0), now.AsSpan(0, have - Tag), now.AsSpan(have - Tag, Tag), plain.AsSpan(0, have - Tag));
            to.Write(plain, 0, have - Tag);
            if (more == 0 || firstOnly) return;
            (now, next, have) = (next, now, more);
        }
    }
    /// From one key to another through memory only: what is inside never lies open on the disk.
    public static void Relock(Stream from, Stream to, Key[] keys, Key key)
    {
        using var give = new AnonymousPipeServerStream(PipeDirection.Out);
        var end = give.ClientSafePipeHandle; // taken first: a tiny file may be done before it is asked for
        var opened = Task.Run(() => { using (give) Open(from, give, keys); });
        try { using var take = new AnonymousPipeClientStream(PipeDirection.In, end); Lock(take, to, key); }
        catch { try { opened.Wait(); } catch (AggregateException) { } throw; }
        opened.GetAwaiter().GetResult(); // damaged or cut: what was written so far is not whole
    }
}
