using System.Net;
using MATRIX.Desktop.Services;

namespace MATRIX.Network.Tests;

public sealed class DnsConfigurationTests
{
    [Fact]
    public void SetDnsCommand_UsesValidatedServerList()
    {
        var servers = new[] { IPAddress.Parse("1.1.1.1"), IPAddress.Parse("8.8.8.8") };

        Assert.Equal(new[] { "/ip/dns/set", "=servers=1.1.1.1,8.8.8.8" }, RouterOsCommands.SetDnsServers(servers));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.SetDnsServers(Array.Empty<IPAddress>()));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.SetDnsServers(new[] { IPAddress.Any }));
    }

    [Fact]
    public async Task SetDnsServers_CreatesBackupBeforeChangingRouter()
    {
        var calls = new List<string>();
        var client = new FakeDnsClient(calls);
        var service = new RouterConfigurationService(client, new FakeBackup(calls), "192.168.88.1");

        var result = await service.SetDnsServersAsync(client, new[] { IPAddress.Parse("9.9.9.9") });

        Assert.Equal(new[] { "export", "backup", "dns" }, calls);
        Assert.Contains("9.9.9.9", result);
    }

    private sealed class FakeDnsClient(List<string> calls) : IRouterInterfaceConfigurationClient, IRouterDnsConfigurationClient
    {
        public Task<string> ExportConfigurationAsync(CancellationToken cancellationToken = default)
        {
            calls.Add("export");
            return Task.FromResult("/ip dns set servers=1.1.1.1");
        }

        public Task<RouterInterface> SetInterfaceEnabledAsync(string routerItemId, bool enabled, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<RouterInterface> RenameInterfaceAsync(string routerItemId, string newName, CancellationToken cancellationToken = default) => throw new NotSupportedException();

        public Task<string> SetDnsServersAsync(IReadOnlyList<IPAddress> servers, CancellationToken cancellationToken = default)
        {
            calls.Add("dns");
            return Task.FromResult(string.Join(',', servers.Select(address => address.ToString())));
        }
    }

    private sealed class FakeBackup(List<string> calls) : IRouterBackupStore
    {
        public Task<string> SaveProtectedExportAsync(string routerAddress, string export, CancellationToken cancellationToken = default)
        {
            calls.Add("backup");
            return Task.FromResult("protected-backup");
        }
    }
}