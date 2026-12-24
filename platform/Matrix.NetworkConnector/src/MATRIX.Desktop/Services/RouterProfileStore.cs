using System.IO;
using System.Text.Json;

namespace MATRIX.Desktop.Services;

public sealed record RouterConnectionProfile(string Address, int Port, string Username, string Password, bool UseTls = true);
public sealed record SavedRouterProfile(string Id, string Name, RouterConnectionProfile Connection);

public sealed class RouterProfileStore
{
    private const string FormatPrefix = "MATRIX.ROUTER.PROFILE.1\n";
    private readonly string _profilePath;

    public RouterProfileStore(string? profilePath = null)
    {
        _profilePath = profilePath ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "MATRIX", "NetworkConnector", "router-credentials.dpapi");
    }

    public void Save(RouterConnectionProfile profile)
    {
        if (string.IsNullOrWhiteSpace(profile.Address) || profile.Address.Any(char.IsControl))
            throw new ArgumentException("Router address is invalid.", nameof(profile));
        if (profile.Port is < 1 or > 65535)
            throw new ArgumentOutOfRangeException(nameof(profile), "Router API port must be between 1 and 65535.");
        if (string.IsNullOrWhiteSpace(profile.Username) || profile.Username.Any(char.IsControl))
            throw new ArgumentException("Router username is invalid.", nameof(profile));

        var folder = Path.GetDirectoryName(Path.GetFullPath(_profilePath))!;
        Directory.CreateDirectory(folder);
        var payload = FormatPrefix + JsonSerializer.Serialize(profile);
        File.WriteAllBytes(_profilePath, CredentialProtector.Protect(payload));
    }

    public RouterConnectionProfile? Load()
    {
        if (!File.Exists(_profilePath)) return null;
        var payload = CredentialProtector.Unprotect(File.ReadAllBytes(_profilePath));
        if (payload.StartsWith(FormatPrefix, StringComparison.Ordinal))
            return JsonSerializer.Deserialize<RouterConnectionProfile>(payload[FormatPrefix.Length..]);

        var legacy = payload.Split('\n');
        if (legacy.Length == 4 && int.TryParse(legacy[1], out var port))
            return new RouterConnectionProfile(legacy[0].TrimEnd('\r'), port, legacy[2].TrimEnd('\r'), legacy[3].TrimEnd('\r'));
        throw new InvalidDataException("The saved router profile has an unsupported format.");
    }

    public void Delete()
    {
        if (File.Exists(_profilePath)) File.Delete(_profilePath);
    }
}

public sealed class RouterProfileRegistryStore
{
    private readonly string _registryPath;
    private readonly bool _usesDefaultRegistry;

    public RouterProfileRegistryStore(string? registryPath = null)
    {
        _usesDefaultRegistry = registryPath is null;
        _registryPath = registryPath ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "MATRIX", "NetworkConnector", "router-profiles.dpapi");
    }

    public IReadOnlyList<SavedRouterProfile> LoadAll()
    {
        if (!File.Exists(_registryPath))
        {
            if (!_usesDefaultRegistry) return Array.Empty<SavedRouterProfile>();
            var legacy = new RouterProfileStore().Load();
            return legacy is null ? Array.Empty<SavedRouterProfile>() : new[]
            {
                new SavedRouterProfile(Guid.NewGuid().ToString("N"), legacy.Address, legacy)
            };
        }
        var json = CredentialProtector.Unprotect(File.ReadAllBytes(_registryPath));
        return JsonSerializer.Deserialize<List<SavedRouterProfile>>(json) ?? new List<SavedRouterProfile>();
    }

    public SavedRouterProfile Save(string name, RouterConnectionProfile connection)
    {
        if (string.IsNullOrWhiteSpace(name) || name.Length > 120 || name.Any(char.IsControl))
            throw new ArgumentException("Router profile name is invalid.", nameof(name));
        if (connection is null) throw new ArgumentNullException(nameof(connection));
        var profiles = LoadAll().ToList();
        var existing = profiles.FirstOrDefault(profile =>
            string.Equals(profile.Connection.Address, connection.Address, StringComparison.OrdinalIgnoreCase)
            && profile.Connection.Port == connection.Port);
        var saved = existing is null
            ? new SavedRouterProfile(Guid.NewGuid().ToString("N"), name.Trim(), connection)
            : existing with { Name = name.Trim(), Connection = connection };
        if (existing is not null) profiles.Remove(existing);
        profiles.Add(saved);
        Write(profiles);
        return saved;
    }

    public void Remove(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Length > 128 || id.Any(char.IsControl))
            throw new ArgumentException("Router profile ID is invalid.", nameof(id));
        var profiles = LoadAll().Where(profile => !string.Equals(profile.Id, id, StringComparison.Ordinal)).ToList();
        Write(profiles);
    }

    private void Write(IReadOnlyList<SavedRouterProfile> profiles)
    {
        var folder = Path.GetDirectoryName(_registryPath);
        if (!string.IsNullOrWhiteSpace(folder)) Directory.CreateDirectory(folder);
        var json = JsonSerializer.Serialize(profiles);
        File.WriteAllBytes(_registryPath, CredentialProtector.Protect(json));
    }
}