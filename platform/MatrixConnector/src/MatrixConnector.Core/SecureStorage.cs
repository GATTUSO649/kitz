using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace MatrixConnector.Core;

public sealed class SecureStorage
{
    private readonly string _directory;

    public SecureStorage(string? directory = null)
    {
        _directory = directory ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MATRIX", "Connector");
        Directory.CreateDirectory(_directory);
    }

    public void Save(ConnectorConfig config)
    {
        var file = Path.Combine(_directory, "config.dpapi");
        var plain = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(config));
        var encrypted = ProtectedData.Protect(plain, null, DataProtectionScope.CurrentUser);
        File.WriteAllBytes(file, encrypted);
    }

    public ConnectorConfig? Load()
    {
        var file = Path.Combine(_directory, "config.dpapi");
        if (!File.Exists(file)) return null;
        try
        {
            var decrypted = ProtectedData.Unprotect(File.ReadAllBytes(file), null, DataProtectionScope.CurrentUser);
            return JsonSerializer.Deserialize<ConnectorConfig>(Encoding.UTF8.GetString(decrypted));
        }
        catch (CryptographicException)
        {
            return null;
        }
    }

    public void Clear()
    {
        var file = Path.Combine(_directory, "config.dpapi");
        if (File.Exists(file)) File.Delete(file);
    }
}
