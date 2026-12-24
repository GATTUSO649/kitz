using System.IO;

namespace MATRIX.Desktop.Services;

public interface IRouterInterfaceConfigurationClient
{
    Task<string> ExportConfigurationAsync(CancellationToken cancellationToken = default);
    Task<RouterInterface> SetInterfaceEnabledAsync(string routerItemId, bool enabled, CancellationToken cancellationToken = default);
    Task<RouterInterface> RenameInterfaceAsync(string routerItemId, string newName, CancellationToken cancellationToken = default);
}

public interface IRouterDnsConfigurationClient
{
    Task<string> SetDnsServersAsync(IReadOnlyList<System.Net.IPAddress> servers, CancellationToken cancellationToken = default);
}

public interface IRouterBackupStore
{
    Task<string> SaveProtectedExportAsync(string routerAddress, string export, CancellationToken cancellationToken = default);
}

public sealed class ProtectedRouterBackupStore(string? backupDirectory = null) : IRouterBackupStore
{
    private readonly string _backupDirectory = backupDirectory ?? Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "MATRIX", "NetworkConnector", "RouterBackups");

    public async Task<string> SaveProtectedExportAsync(string routerAddress, string export, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(export)) throw new InvalidDataException("RouterOS configuration export is empty.");
        var safeAddress = string.Concat(routerAddress.Select(character => char.IsAsciiLetterOrDigit(character) || character is '.' or '-' or '_' ? character : '_'));
        Directory.CreateDirectory(_backupDirectory);
        var path = Path.Combine(_backupDirectory, $"{safeAddress}-{DateTime.UtcNow:yyyyMMdd-HHmmssfff}.rsc.dpapi");
        await File.WriteAllBytesAsync(path, CredentialProtector.Protect(export), cancellationToken);
        return path;
    }
}

public sealed record RouterConfigurationResult(RouterInterface Interface, string ProtectedBackupPath);

public sealed class RouterConfigurationService(IRouterInterfaceConfigurationClient client, IRouterBackupStore backupStore, string routerAddress)
{
    public async Task<RouterConfigurationResult> SetInterfaceEnabledAsync(string routerItemId, bool enabled, CancellationToken cancellationToken = default)
    {
        var backup = await CreateRequiredBackupAsync(cancellationToken);
        var verified = await client.SetInterfaceEnabledAsync(routerItemId, enabled, cancellationToken);
        return new RouterConfigurationResult(verified, backup);
    }

    public async Task<RouterConfigurationResult> RenameInterfaceAsync(string routerItemId, string newName, CancellationToken cancellationToken = default)
    {
        var backup = await CreateRequiredBackupAsync(cancellationToken);
        var verified = await client.RenameInterfaceAsync(routerItemId, newName, cancellationToken);
        return new RouterConfigurationResult(verified, backup);
    }

    public async Task<string> SetDnsServersAsync(IRouterDnsConfigurationClient dnsClient, IReadOnlyList<System.Net.IPAddress> servers, CancellationToken cancellationToken = default)
    {
        var backup = await CreateRequiredBackupAsync(cancellationToken);
        var applied = await dnsClient.SetDnsServersAsync(servers, cancellationToken);
        return $"{applied} | protected pre-change export: {backup}";
    }

    private async Task<string> CreateRequiredBackupAsync(CancellationToken cancellationToken)
    {
        var export = await client.ExportConfigurationAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(export))
            throw new InvalidDataException("No configuration change was attempted because RouterOS returned an empty export.");
        return await backupStore.SaveProtectedExportAsync(routerAddress, export, cancellationToken);
    }
}