using System.Text.Json;

namespace MATRIX.Desktop.Services;

public sealed record MatrixConnectorCredentials(string RouterId, string AgentId, string EnrollmentToken);

public sealed class MatrixConnectorCredentialStore
{
    private readonly string _credentialPath;

    public MatrixConnectorCredentialStore(string? credentialPath = null)
    {
        _credentialPath = credentialPath ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "MATRIX", "NetworkConnector", "connector.credentials.dpapi");
    }

    public void Save(MatrixConnectorCredentials credentials)
    {
        if (credentials is null) throw new ArgumentNullException(nameof(credentials));
        if (string.IsNullOrWhiteSpace(credentials.RouterId) || string.IsNullOrWhiteSpace(credentials.AgentId) || string.IsNullOrWhiteSpace(credentials.EnrollmentToken))
            throw new ArgumentException("Connector credentials are incomplete.", nameof(credentials));
        var folder = Path.GetDirectoryName(_credentialPath);
        if (!string.IsNullOrWhiteSpace(folder)) Directory.CreateDirectory(folder);
        var json = JsonSerializer.Serialize(credentials);
        File.WriteAllBytes(_credentialPath, CredentialProtector.Protect(json));
    }

    public MatrixConnectorCredentials? Load()
    {
        if (!File.Exists(_credentialPath)) return null;
        var json = CredentialProtector.Unprotect(File.ReadAllBytes(_credentialPath));
        return JsonSerializer.Deserialize<MatrixConnectorCredentials>(json);
    }

    public void Delete()
    {
        if (File.Exists(_credentialPath)) File.Delete(_credentialPath);
    }
}
