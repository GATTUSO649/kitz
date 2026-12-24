using System.Buffers.Binary;
using System.IO;
using System.Text;

namespace MATRIX.Desktop.Services;

public sealed record RouterOsResponse(string Kind, IReadOnlyDictionary<string, string> Values);

public static class RouterOsProtocol
{
    public static byte[] EncodeLength(int length)
    {
        if (length < 0)
            throw new ArgumentOutOfRangeException(nameof(length));

        if (length < 0x80) return new[] { (byte)length };
        if (length < 0x4000) return new[] { (byte)((length >> 8) | 0x80), (byte)length };
        if (length < 0x200000) return new[] { (byte)((length >> 16) | 0xC0), (byte)(length >> 8), (byte)length };
        if (length < 0x10000000) return new[] { (byte)((length >> 24) | 0xE0), (byte)(length >> 16), (byte)(length >> 8), (byte)length };

        var buffer = new byte[5];
        buffer[0] = 0xF0;
        BinaryPrimitives.WriteInt32BigEndian(buffer.AsSpan(1), length);
        return buffer;
    }

    public static int GetLengthFieldSize(byte first)
    {
        if (first < 0x80) return 1;
        if (first < 0xC0) return 2;
        if (first < 0xE0) return 3;
        if (first < 0xF0) return 4;
        if (first == 0xF0) return 5;
        throw new InvalidDataException("RouterOS API length field uses a reserved prefix.");
    }

    public static bool TryDecodeLength(ReadOnlySpan<byte> prefix, out int length, out int bytesConsumed)
    {
        length = 0;
        bytesConsumed = 0;
        if (prefix.IsEmpty) return false;

        var fieldSize = GetLengthFieldSize(prefix[0]);
        if (prefix.Length < fieldSize) return false;
        bytesConsumed = fieldSize;
        length = fieldSize switch
        {
            1 => prefix[0],
            2 => ((prefix[0] & 0x3F) << 8) | prefix[1],
            3 => ((prefix[0] & 0x1F) << 16) | (prefix[1] << 8) | prefix[2],
            4 => ((prefix[0] & 0x0F) << 24) | (prefix[1] << 16) | (prefix[2] << 8) | prefix[3],
            _ => BinaryPrimitives.ReadInt32BigEndian(prefix.Slice(1, 4))
        };
        if (length < 0)
            throw new InvalidDataException("RouterOS API word length exceeds the supported range.");
        return true;
    }

    public static byte[] EncodeSentence(IEnumerable<string> words)
    {
        using var output = new MemoryStream();
        foreach (var word in words)
        {
            var bytes = Encoding.UTF8.GetBytes(word);
            output.Write(EncodeLength(bytes.Length));
            output.Write(bytes);
        }
        output.WriteByte(0);
        return output.ToArray();
    }

    public static RouterOsResponse ParseResponse(IReadOnlyList<string> sentence)
    {
        if (sentence.Count == 0)
            return new RouterOsResponse("empty", new Dictionary<string, string>());
        return new RouterOsResponse(sentence[0], ParseWords(sentence.Skip(1)));
    }

    public static Dictionary<string, string> ParseWords(IEnumerable<string> words)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var word in words)
        {
            if (!word.StartsWith('=') || word.Length < 2) continue;
            var separator = word.IndexOf('=', 1);
            if (separator > 1) result[word[1..separator]] = word[(separator + 1)..];
        }
        return result;
    }
}