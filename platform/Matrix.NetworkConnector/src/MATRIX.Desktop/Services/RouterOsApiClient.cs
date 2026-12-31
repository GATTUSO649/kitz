using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.IO;
using System.Security.Authentication;
using System.Text;
using System.Security.Cryptography;

namespace MATRIX.Desktop.Services;

public sealed record RouterInterface(string Id, string Name, string Type, string Running, string Disabled);
public sealed record RouterSnapshot(string Identity, string Version, string Uptime, string CpuLoad, string FreeMemory, IReadOnlyList<RouterInterface> Interfaces);
public sealed record RouterCapabilities(string Identity, string Version, string Architecture, string BoardName, string Model, bool WirelessSupported, bool Ipv6Supported, IReadOnlyList<string> Packages);

public sealed class RouterOsAuthenticationException(string message) : Exception(message);
public sealed class RouterOsApiException(string message) : Exception(message);

public enum RouterConnectionFailureKind
{
    Unreachable,
    AuthenticationRejected,
    ApiRequestRejected,
    SecureTransportFailed,
    Interrupted,
    Unknown
}

public static class RouterConnectionFailureClassifier
{
    public static RouterConnectionFailureKind Classify(Exception exception) => exception switch
    {
        RouterOsAuthenticationException => RouterConnectionFailureKind.AuthenticationRejected,
        RouterOsApiException => RouterConnectionFailureKind.ApiRequestRejected,
        AuthenticationException => RouterConnectionFailureKind.SecureTransportFailed,
        SocketException or OperationCanceledException => RouterConnectionFailureKind.Unreachable,
        IOException => RouterConnectionFailureKind.Interrupted,
        _ => RouterConnectionFailureKind.Unknown
    };

    public static string Describe(Exception exception) => Classify(exception) switch
    {
        RouterConnectionFailureKind.Unreachable => "Router unreachable or RouterOS API unavailable. Check the router IP, network path, API-SSL port, and firewall.",
        RouterConnectionFailureKind.AuthenticationRejected => "Router reachable, but RouterOS rejected the supplied username or password.",
        RouterConnectionFailureKind.ApiRequestRejected => "Router reachable and login accepted, but RouterOS rejected a required API request. Check API permissions and RouterOS compatibility.",
        RouterConnectionFailureKind.SecureTransportFailed => "Router API endpoint reached, but TLS negotiation or certificate validation failed. Check API-SSL and the router certificate.",
        RouterConnectionFailureKind.Interrupted => "The RouterOS API connection was interrupted before verification completed. This is not confirmed as a password failure.",
        _ => "Router connection could not be verified. Check the API service, security settings, address, and credentials."
    };
}

public sealed class RouterOsApiClient : IAsyncDisposable, IRouterInterfaceConfigurationClient, IRouterDnsConfigurationClient
{
    private const int MaximumSentenceBytes = 1_048_576;
    private readonly TcpClient _tcp;
    private readonly Stream _stream;
    private readonly SemaphoreSlim _requestLock = new(1, 1);
    private readonly string _host;
    private readonly int _port;
    private readonly string _username;
    private readonly string _password;
    private readonly bool _useTls;

    private RouterOsApiClient(TcpClient tcp, Stream stream, string host, int port, string username, string password, bool useTls)
    {
        _tcp = tcp;
        _stream = stream;
        _host = host;
        _port = port;
        _username = username;
        _password = password;
        _useTls = useTls;
    }

    public static async Task<RouterOsApiClient> ConnectAsync(string host, int port, string username, string password, bool useTls = true, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(host) || string.IsNullOrWhiteSpace(username))
            throw new ArgumentException("Router address and username are required.");
        if (host.Any(char.IsControl) || username.Any(char.IsControl) || password.Any(char.IsControl))
            throw new ArgumentException("Router address and credentials must not contain control characters.");
        if (port is < 1 or > 65535)
            throw new ArgumentOutOfRangeException(nameof(port));

        var tcp = new TcpClient();
        try
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(8));
            await tcp.ConnectAsync(host, port, timeout.Token);
            Stream stream = tcp.GetStream();
            if (useTls)
            {
                var tls = new SslStream(tcp.GetStream(), leaveInnerStreamOpen: false);
                await tls.AuthenticateAsClientAsync(new SslClientAuthenticationOptions
                {
                    TargetHost = host,
                    EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13
                }, timeout.Token);
                stream = tls;
            }
            var client = new RouterOsApiClient(tcp, stream, host, port, username, password, useTls);
            await client.LoginAsync(username, password, timeout.Token);
            return client;
        }
        catch
        {
            tcp.Dispose();
            throw;
        }
    }

    public static Task<RouterOsApiClient> ConnectAsync(string host, int port, string username, string password, CancellationToken cancellationToken)
        => ConnectAsync(host, port, username, password, useTls: true, cancellationToken);

    public bool IsConnected => _tcp.Connected && _stream.CanWrite && _stream.CanRead;

    public async Task<RouterSnapshot> VerifyConnectionAsync(CancellationToken cancellationToken = default)
        => await ReadSnapshotAsync(cancellationToken);

    public async Task<RouterOsApiClient> ReconnectAsync(CancellationToken cancellationToken = default)
    {
        await DisposeAsync();
        return await ConnectAsync(_host, _port, _username, _password, useTls: _useTls, cancellationToken);
    }

    public static async Task<RouterSnapshot> ConnectAndReadAsync(string host, int port, string username, string password, CancellationToken cancellationToken = default)
    {
        await using var client = await ConnectAsync(host, port, username, password, useTls: true, cancellationToken);
        return await client.ReadSnapshotAsync(cancellationToken);
    }

    public static string BuildChallengeResponse(string password, string challenge)
    {
        if (string.IsNullOrWhiteSpace(password) || password.Any(char.IsControl)) throw new ArgumentException("RouterOS password is invalid.", nameof(password));
        if (string.IsNullOrWhiteSpace(challenge) || challenge.Any(char.IsControl)) throw new ArgumentException("RouterOS login challenge is invalid.", nameof(challenge));
        var challengeBytes = Encoding.UTF8.GetBytes(challenge);
        var passwordBytes = Encoding.UTF8.GetBytes(password);
        var combined = new byte[1 + passwordBytes.Length + challengeBytes.Length];
        combined[0] = 0;
        passwordBytes.CopyTo(combined, 1);
        challengeBytes.CopyTo(combined, 1 + passwordBytes.Length);
        return Convert.ToHexString(MD5.HashData(combined)).ToLowerInvariant();
    }

    private async Task LoginAsync(string username, string password, CancellationToken token)
    {
        await WriteSentenceAsync(new[] { "/login", $"=name={username}", $"=password={password}" }, token);
        while (true)
        {
            var sentence = await ReadSentenceAsync(token);
            if (sentence.Count == 0) continue;
            if (sentence[0] == "!done") return;
            if (sentence[0] is "!trap" or "!fatal")
            {
                var values = ParseWords(sentence.Skip(1));
                if (values.TryGetValue("ret", out var challenge) && !string.IsNullOrWhiteSpace(challenge))
                {
                    await WriteSentenceAsync(new[] { "/login", $"=name={username}", $"=response=00{BuildChallengeResponse(password, challenge)}" }, token);
                    continue;
                }
                throw new RouterOsAuthenticationException(Value(values, "message", "RouterOS rejected the supplied credentials."));
            }
        }
    }

    public async Task<RouterCapabilities> ReadCapabilitiesAsync(CancellationToken cancellationToken = default)
    {
        var identity = await QueryOneAsync("/system/identity/print", cancellationToken);
        var resource = await QueryOneAsync("/system/resource/print", cancellationToken);
        var routerboard = new Dictionary<string, string>();
        try { routerboard = await QueryOneAsync("/system/routerboard/print", cancellationToken); }
        catch (RouterOsApiException) { }
        var packages = new List<Dictionary<string, string>>();
        try { packages.AddRange(await QueryAsync("/system/package/print", cancellationToken)); }
        catch (RouterOsApiException) { }
        var wirelessAvailable = true;
        try { await QueryAsync("/interface/wireless/print", cancellationToken); }
        catch (RouterOsApiException) { wirelessAvailable = false; }
        var ipv6Available = true;
        try { await QueryAsync("/ipv6/address/print", cancellationToken); }
        catch (RouterOsApiException) { ipv6Available = false; }
        return new RouterCapabilities(
            Value(identity, "name", "Unknown"),
            Value(resource, "version", "Unknown"),
            Value(resource, "architecture-name", "Unknown"),
            Value(routerboard, "board-name", "Unknown"),
            Value(routerboard, "model", Value(resource, "board-name", "Unknown")),
            wirelessAvailable,
            ipv6Available,
            packages.Select(row => Value(row, "name", "Unknown")).Where(name => name != "Unknown").Distinct(StringComparer.OrdinalIgnoreCase).ToArray());
    }

    public async Task<RouterSnapshot> ReadSnapshotAsync(CancellationToken cancellationToken = default)
    {
        var identity = await QueryOneAsync("/system/identity/print", cancellationToken);
        var resource = await QueryOneAsync("/system/resource/print", cancellationToken);
        var interfaces = await QueryAsync("/interface/print", cancellationToken);
        return new RouterSnapshot(
            Value(identity, "name", "Unknown"),
            Value(resource, "version", "Unknown"),
            Value(resource, "uptime", "Unknown"),
            Value(resource, "cpu-load", "Unknown"),
            Value(resource, "free-memory", "Unknown"),
            interfaces.Select(row => new RouterInterface(Value(row, ".id", ""), Value(row, "name", ""), Value(row, "type", ""), Value(row, "running", "false"), Value(row, "disabled", "false"))).ToArray());
    }

    public async Task<RouterInterface> SetInterfaceEnabledAsync(string routerItemId, bool enabled, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.SetInterfaceEnabled(routerItemId, enabled), cancellationToken);
        var verified = await QueryInterfaceAsync(routerItemId, cancellationToken);
        var expectedDisabled = enabled ? "false" : "true";
        if (!string.Equals(verified.Disabled, expectedDisabled, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"RouterOS did not verify interface state. Expected disabled={expectedDisabled}, received disabled={verified.Disabled}.");
        return verified;
    }

    public async Task<RouterInterface> RenameInterfaceAsync(string routerItemId, string newName, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.RenameInterface(routerItemId, newName), cancellationToken);
        var verified = await QueryInterfaceAsync(routerItemId, cancellationToken);
        if (!string.Equals(verified.Name, newName, StringComparison.Ordinal))
            throw new InvalidOperationException($"RouterOS did not verify interface name. Expected '{newName}', received '{verified.Name}'.");
        return verified;
    }

    public async Task<string> ExportConfigurationAsync(CancellationToken cancellationToken = default)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(20));
        var token = timeout.Token;
        var chunks = new List<string>();
        await _requestLock.WaitAsync(token);
        try
        {
            await WriteSentenceAsync(new[] { "/export" }, token);
            while (true)
            {
                var response = await ReadSentenceAsync(token);
                if (response.Count == 0) continue;
                if (response[0] == "!done")
                {
                    var values = ParseWords(response.Skip(1));
                    if (values.TryGetValue("ret", out var ret) && !string.IsNullOrWhiteSpace(ret))
                        chunks.Add(ret);
                    break;
                }
                if (response[0] is "!trap" or "!fatal")
                    throw new RouterOsApiException(Value(ParseWords(response.Skip(1)), "message", "RouterOS rejected the configuration export."));
                var row = ParseWords(response.Skip(1));
                if (row.TryGetValue("ret", out var line) && !string.IsNullOrWhiteSpace(line))
                    chunks.Add(line);
            }
        }
        finally
        {
            _requestLock.Release();
        }

        var export = string.Join(Environment.NewLine, chunks);
        if (string.IsNullOrWhiteSpace(export))
            throw new InvalidOperationException("RouterOS returned an empty configuration export; no change will be attempted.");
        return export;
    }

    public Task<IReadOnlyList<Dictionary<string, string>>> ReadDhcpServersAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/dhcp-server/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadDhcpNetworksAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/dhcp-server/network/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadDhcpLeasesAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/dhcp-server/lease/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadDhcpPoolsAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/pool/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadIpAddressesAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/address/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadQueueTreesAsync(CancellationToken cancellationToken = default) => QueryAsync("/queue/tree/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadQueueTypesAsync(CancellationToken cancellationToken = default) => QueryAsync("/queue/type/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadBridgesAsync(CancellationToken cancellationToken = default) => QueryAsync("/interface/bridge/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadBridgePortsAsync(CancellationToken cancellationToken = default) => QueryAsync("/interface/bridge/port/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadBridgeVlansAsync(CancellationToken cancellationToken = default) => QueryAsync("/interface/bridge/vlan/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadVlanInterfacesAsync(CancellationToken cancellationToken = default) => QueryAsync("/interface/vlan/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadWirelessInterfacesAsync(CancellationToken cancellationToken = default) => QueryAsync("/interface/wireless/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadWirelessStationsAsync(CancellationToken cancellationToken = default) => QueryAsync("/interface/wireless/registration-table/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadDnsConfigurationAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/dns/print", cancellationToken);

    public async Task<Dictionary<string, string>> AddDhcpStaticLeaseAsync(string macAddress, IPAddress address, string serverName, string comment, CancellationToken cancellationToken = default)
    {
        var servers = await ReadDhcpServersAsync(cancellationToken);
        if (!servers.Any(server => string.Equals(Value(server, "name", ""), serverName, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("The selected DHCP server does not exist on this router.");
        var leases = await ReadDhcpLeasesAsync(cancellationToken);
        if (leases.Any(lease => string.Equals(Value(lease, "mac-address", ""), macAddress, StringComparison.OrdinalIgnoreCase)
            || string.Equals(Value(lease, "address", ""), address.ToString(), StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("A DHCP lease already uses this MAC address or IPv4 address.");

        await ExecuteAsync(RouterOsCommands.AddDhcpStaticLease(macAddress, address, serverName, comment), cancellationToken);
        var updatedLeases = await ReadDhcpLeasesAsync(cancellationToken);
        var created = updatedLeases.SingleOrDefault(lease =>
            string.Equals(Value(lease, "mac-address", ""), macAddress, StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(lease, "address", ""), address.ToString(), StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(lease, "server", ""), serverName, StringComparison.OrdinalIgnoreCase));
        if (created is null || !IsStaticDhcpLease(created))
            throw new InvalidOperationException("RouterOS did not verify the new static DHCP lease.");
        return created;
    }

    public async Task RemoveDhcpStaticLeaseAsync(string routerItemId, CancellationToken cancellationToken = default)
    {
        var current = await QueryAsync(new[] { "/ip/dhcp-server/lease/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (current.Count != 1 || !IsStaticDhcpLease(current[0]))
            throw new InvalidOperationException("Only a lease RouterOS explicitly identifies as static can be removed by this action.");
        await ExecuteAsync(RouterOsCommands.RemoveDhcpStaticLease(routerItemId), cancellationToken);
        var remaining = await QueryAsync(new[] { "/ip/dhcp-server/lease/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (remaining.Count != 0)
            throw new InvalidOperationException("RouterOS still reports the DHCP lease after removal.");
    }

    public async Task<Dictionary<string, string>> AddDhcpNetworkAsync(string address, string gateway, string dhcpServer, string dnsServers, string comment, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddDhcpNetwork(address, gateway, dhcpServer, dnsServers, comment), cancellationToken);
        var matches = await ReadDhcpNetworksAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "address", ""), address, StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "gateway", ""), gateway, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the DHCP network after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddIpAddressAsync(string address, string interfaceName, string comment, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddIpAddress(address, interfaceName, comment), cancellationToken);
        var matches = await ReadIpAddressesAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "address", ""), address, StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "interface", ""), interfaceName, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the IP address after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddStaticRouteAsync(string dstAddress, string gateway, string routingTable, int distance, string comment, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddStaticRoute(dstAddress, gateway, routingTable, distance, comment), cancellationToken);
        var matches = await ReadRoutesAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "dst-address", ""), dstAddress, StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "gateway", ""), gateway, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the static route after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddFirewallRuleAsync(string chain, string action, string srcAddress, string dstAddress, string protocol, string comment, bool disabled, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddFirewallRule(chain, action, srcAddress, dstAddress, protocol, comment, disabled), cancellationToken);
        var matches = await ReadFirewallRulesAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "chain", ""), chain, StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "action", ""), action, StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "comment", ""), comment, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the firewall rule after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddMasqueradeRuleAsync(string outInterface, string srcAddress, string comment, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddMasqueradeRule(outInterface, srcAddress, comment), cancellationToken);
        var matches = await ReadNatRulesAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "chain", ""), "srcnat", StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "action", ""), "masquerade", StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "out-interface", ""), outInterface, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the masquerade rule after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddBridgeAsync(string name, bool vlanFiltering, string comment, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddBridge(name, vlanFiltering, comment), cancellationToken);
        var matches = await ReadBridgesAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "name", ""), name, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the bridge after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddBridgePortAsync(string bridge, string interfaceName, string pvid, bool tagged, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddBridgePort(bridge, interfaceName, pvid, tagged), cancellationToken);
        var matches = await ReadBridgePortsAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "bridge", ""), bridge, StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "interface", ""), interfaceName, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the bridge port after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddBridgeVlanAsync(string bridge, int vlanId, string taggedPorts, string untaggedPorts, string comment, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddBridgeVlan(bridge, vlanId, taggedPorts, untaggedPorts, comment), cancellationToken);
        var matches = await ReadBridgeVlansAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "bridge", ""), bridge, StringComparison.OrdinalIgnoreCase)
            && string.Equals(Value(row, "vlan-ids", ""), vlanId.ToString(System.Globalization.CultureInfo.InvariantCulture), StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the bridge VLAN after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddVlanInterfaceAsync(string name, string interfaceName, int vlanId, string comment, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddVlanInterface(name, interfaceName, vlanId, comment), cancellationToken);
        var matches = await ReadVlanInterfacesAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "name", ""), name, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the VLAN interface after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> SetWirelessInterfaceDisabledAsync(string routerItemId, bool disabled, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.SetWirelessInterfaceDisabled(routerItemId, disabled), cancellationToken);
        var matches = await ReadWirelessInterfacesAsync(cancellationToken);
        var verified = matches.SingleOrDefault(row => string.Equals(Value(row, ".id", ""), routerItemId, StringComparison.OrdinalIgnoreCase));
        if (verified is null || !string.Equals(Value(verified, "disabled", "false"), disabled ? "true" : "false", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("RouterOS did not verify the wireless interface state.");
        return verified;
    }

    public async Task<Dictionary<string, string>> AddQueueTreeAsync(string name, string parent, string packetMark, string maxLimit, int priority, string comment, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddQueueTree(name, parent, packetMark, maxLimit, priority, comment), cancellationToken);
        var matches = await ReadQueueTreesAsync(cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "name", ""), name, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the queue tree after creation.");
        return created;
    }

    public async Task RemoveRouterItemAsync(string removalPath, string routerItemId, Func<CancellationToken, Task<IReadOnlyList<Dictionary<string, string>>>> readAfterRemoval, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.RemoveRouterItem(removalPath, routerItemId), cancellationToken);
        var remaining = await readAfterRemoval(cancellationToken);
        if (remaining.Any(row => string.Equals(Value(row, ".id", ""), routerItemId, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("RouterOS still reports the removed item after the operation.");
    }

    public async Task<string> SetDnsServersAsync(IReadOnlyList<IPAddress> servers, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.SetDnsServers(servers), cancellationToken);
        var rows = await ReadDnsConfigurationAsync(cancellationToken);
        var actual = rows.FirstOrDefault()?.GetValueOrDefault("servers") ?? "";
        var expected = string.Join(',', servers.Distinct().Select(address => address.ToString()));
        var normalizedActual = string.Join(',', actual.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries));
        if (!string.Equals(normalizedActual, expected, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException($"RouterOS DNS read-back did not match. Expected '{expected}', received '{actual}'.");
        return actual;
    }

    public Task<IReadOnlyList<Dictionary<string, string>>> ReadRoutesAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/route/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadNatRulesAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/firewall/nat/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadFirewallRulesAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/firewall/filter/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadSimpleQueuesAsync(CancellationToken cancellationToken = default) => QueryAsync("/queue/simple/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadHotspotUsersAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/hotspot/user/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadHotspotSessionsAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/hotspot/active/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadHotspotProfilesAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/hotspot/user/profile/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadSystemLogsAsync(CancellationToken cancellationToken = default) => QueryAsync("/log/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadServicesAsync(CancellationToken cancellationToken = default) => QueryAsync("/ip/service/print", cancellationToken);
    public Task<IReadOnlyList<Dictionary<string, string>>> ReadCertificatesAsync(CancellationToken cancellationToken = default) => QueryAsync("/certificate/print", cancellationToken);

    public async Task<Dictionary<string, string>> EnsureApiSslCertificateAsync(string name, string commonName, string ipAddress, int daysValid, CancellationToken cancellationToken = default)
    {
        var existing = await ReadCertificatesAsync(cancellationToken);
        var certificate = existing.SingleOrDefault(row => string.Equals(Value(row, "name", ""), name, StringComparison.OrdinalIgnoreCase));
        if (certificate is null)
        {
            await ExecuteAsync(RouterOsCommands.AddSelfSignedCertificate(name, commonName, ipAddress, daysValid), cancellationToken);
            var matches = await ReadCertificatesAsync(cancellationToken);
            certificate = matches.SingleOrDefault(row => string.Equals(Value(row, "name", ""), name, StringComparison.OrdinalIgnoreCase));
            if (certificate is null) throw new InvalidOperationException("RouterOS did not verify creation of the API-SSL certificate.");
        }

        if (!string.Equals(Value(certificate, "trusted", "false"), "true", StringComparison.OrdinalIgnoreCase)
            || !string.Equals(Value(certificate, "valid", "true"), "true", StringComparison.OrdinalIgnoreCase))
        {
            await ExecuteAsync(RouterOsCommands.SignCertificate(name), cancellationToken);
            var matches = await ReadCertificatesAsync(cancellationToken);
            certificate = matches.SingleOrDefault(row => string.Equals(Value(row, "name", ""), name, StringComparison.OrdinalIgnoreCase));
            if (certificate is null) throw new InvalidOperationException("RouterOS did not verify the signed API-SSL certificate.");
        }
        return certificate;
    }

    public async Task<Dictionary<string, string>> EnableApiSslAsync(string certificateName, string allowedAddress, CancellationToken cancellationToken = default)
    {
        var services = await ReadServicesAsync(cancellationToken);
        var apiSsl = services.SingleOrDefault(row => string.Equals(Value(row, "name", ""), "api-ssl", StringComparison.OrdinalIgnoreCase));
        if (apiSsl is null) throw new InvalidOperationException("RouterOS api-ssl service is not available on this device.");
        var id = Value(apiSsl, ".id", "");
        if (string.IsNullOrWhiteSpace(id)) throw new InvalidOperationException("RouterOS did not return an ID for the api-ssl service.");

        await ExecuteAsync(RouterOsCommands.SetApiSslService(id, certificateName, allowedAddress, false), cancellationToken);
        var verifiedServices = await ReadServicesAsync(cancellationToken);
        var verified = verifiedServices.SingleOrDefault(row => string.Equals(Value(row, "name", ""), "api-ssl", StringComparison.OrdinalIgnoreCase));
        if (verified is null
            || !string.Equals(Value(verified, "certificate", ""), certificateName, StringComparison.OrdinalIgnoreCase)
            || !string.Equals(Value(verified, "disabled", "true"), "false", StringComparison.OrdinalIgnoreCase)
            || !string.Equals(Value(verified, "available-from", ""), allowedAddress, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("RouterOS did not verify the api-ssl certificate, allowed address or enabled state.");
        return verified;
    }

    public async Task<Dictionary<string, string>> AddHotspotUserAsync(string username, string password, string profile, string comment, CancellationToken cancellationToken = default)
    {
        var existingUsers = await ReadHotspotUsersAsync(cancellationToken);
        if (existingUsers.Any(user => string.Equals(Value(user, "name", ""), username, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("A hotspot user with that username already exists on this router.");
        if (!string.IsNullOrWhiteSpace(profile))
        {
            var profiles = await ReadHotspotProfilesAsync(cancellationToken);
            if (!profiles.Any(item => string.Equals(Value(item, "name", ""), profile, StringComparison.OrdinalIgnoreCase)))
                throw new InvalidOperationException("The selected hotspot profile does not exist on this router.");
        }

        await ExecuteAsync(RouterOsCommands.AddHotspotUser(username, password, profile, comment), cancellationToken);
        var matches = await QueryAsync(new[] { "/ip/hotspot/user/print", $"?=name={username}" }, cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "name", ""), username, StringComparison.OrdinalIgnoreCase));
        if (created is null || (!string.IsNullOrWhiteSpace(profile) && !string.Equals(Value(created, "profile", ""), profile, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("RouterOS did not verify the created hotspot user and profile.");
        return created;
    }

    public async Task<Dictionary<string, string>> AddHotspotProfileAsync(string name, string addressPool, int sessionTimeoutSeconds, int idleTimeoutSeconds, int sharedUsers, int rateLimitKbps, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddHotspotProfile(name, addressPool, sessionTimeoutSeconds, idleTimeoutSeconds, sharedUsers, rateLimitKbps), cancellationToken);
        var matches = await QueryAsync(new[] { "/ip/hotspot/user/profile/print", $"?=name={name}" }, cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "name", ""), name, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the hotspot profile after creation.");
        return created;
    }

    public async Task RemoveHotspotProfileAsync(string routerItemId, CancellationToken cancellationToken = default)
    {
        var current = await QueryAsync(new[] { "/ip/hotspot/user/profile/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (current.Count != 1) throw new InvalidOperationException("The selected hotspot profile is no longer present on the router.");
        await ExecuteAsync(RouterOsCommands.RemoveHotspotProfile(routerItemId), cancellationToken);
        var remaining = await QueryAsync(new[] { "/ip/hotspot/user/profile/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (remaining.Count != 0) throw new InvalidOperationException("RouterOS still reports the hotspot profile after removal.");
    }

    public async Task<Dictionary<string, string>> AddSimpleQueueAsync(string name, string target, int maxUploadKbps, int maxDownloadKbps, bool disabled, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.AddSimpleQueue(name, target, maxUploadKbps, maxDownloadKbps, disabled), cancellationToken);
        var matches = await QueryAsync(new[] { "/queue/simple/print", $"?=name={name}" }, cancellationToken);
        var created = matches.SingleOrDefault(row => string.Equals(Value(row, "name", ""), name, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the simple queue after creation.");
        return created;
    }

    public async Task<Dictionary<string, string>> SetSimpleQueueEnabledAsync(string routerItemId, bool enabled, CancellationToken cancellationToken = default)
    {
        var current = await QueryAsync(new[] { "/queue/simple/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (current.Count != 1) throw new InvalidOperationException("The selected simple queue is no longer present on the router.");
        await ExecuteAsync(RouterOsCommands.SetSimpleQueueEnabled(routerItemId, enabled), cancellationToken);
        var matches = await QueryAsync(new[] { "/queue/simple/print", $"?=.id={routerItemId}" }, cancellationToken);
        var verified = matches.SingleOrDefault();
        if (verified is null || !string.Equals(Value(verified, "disabled", "false"), enabled ? "false" : "true", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("RouterOS did not verify the simple queue enabled state.");
        return verified;
    }

    public async Task RemoveSimpleQueueAsync(string routerItemId, CancellationToken cancellationToken = default)
    {
        var current = await QueryAsync(new[] { "/queue/simple/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (current.Count != 1) throw new InvalidOperationException("The selected simple queue is no longer present on the router.");
        await ExecuteAsync(RouterOsCommands.RemoveSimpleQueue(routerItemId), cancellationToken);
        var remaining = await QueryAsync(new[] { "/queue/simple/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (remaining.Count != 0) throw new InvalidOperationException("RouterOS still reports the simple queue after removal.");
    }

    public async Task<Dictionary<string, string>> SetHotspotUserEnabledAsync(string routerItemId, bool enabled, CancellationToken cancellationToken = default)
    {
        var current = await QueryAsync(new[] { "/ip/hotspot/user/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (current.Count != 1) throw new InvalidOperationException("The selected hotspot user is no longer present on the router.");
        await ExecuteAsync(RouterOsCommands.SetHotspotUserEnabled(routerItemId, enabled), cancellationToken);
        var verified = await QueryAsync(new[] { "/ip/hotspot/user/print", $"?=.id={routerItemId}" }, cancellationToken);
        var user = verified.SingleOrDefault();
        if (user is null || !string.Equals(Value(user, "disabled", "false"), enabled ? "false" : "true", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("RouterOS did not verify the hotspot user's enabled state.");
        return user;
    }

    public async Task RemoveHotspotUserAsync(string routerItemId, CancellationToken cancellationToken = default)
    {
        var current = await QueryAsync(new[] { "/ip/hotspot/user/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (current.Count != 1) throw new InvalidOperationException("The selected hotspot user is no longer present on the router.");
        await ExecuteAsync(RouterOsCommands.RemoveHotspotUser(routerItemId), cancellationToken);
        var remaining = await QueryAsync(new[] { "/ip/hotspot/user/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (remaining.Count != 0) throw new InvalidOperationException("RouterOS still reports the hotspot user after removal.");
    }

    public Task<IReadOnlyList<Dictionary<string, string>>> ReadFilesAsync(CancellationToken cancellationToken = default) => QueryAsync("/file/print", cancellationToken);

    public async Task<Dictionary<string, string>> CreateBinaryBackupAsync(string name, CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.CreateBinaryBackup(name), cancellationToken);
        var files = await ReadFilesAsync(cancellationToken);
        var backupName = name.EndsWith(".backup", StringComparison.OrdinalIgnoreCase) ? name : $"{name}.backup";
        var created = files.SingleOrDefault(row => string.Equals(Value(row, "name", ""), backupName, StringComparison.OrdinalIgnoreCase));
        if (created is null) throw new InvalidOperationException("RouterOS did not verify the binary backup file after creation.");
        return created;
    }

    public async Task LoadBinaryBackupAsync(string name, CancellationToken cancellationToken = default)
    {
        var files = await ReadFilesAsync(cancellationToken);
        var backupName = name.EndsWith(".backup", StringComparison.OrdinalIgnoreCase) ? name : $"{name}.backup";
        if (!files.Any(row => string.Equals(Value(row, "name", ""), backupName, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("The selected RouterOS binary backup was not found.");
        await ExecuteAsync(RouterOsCommands.LoadBinaryBackup(name), cancellationToken);
    }

    public async Task RebootRouterAsync(CancellationToken cancellationToken = default)
    {
        await ExecuteAsync(RouterOsCommands.RebootRouter(), cancellationToken);
    }

    public async Task DisconnectHotspotSessionAsync(string routerItemId, CancellationToken cancellationToken = default)
    {
        var current = await QueryAsync(new[] { "/ip/hotspot/active/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (current.Count != 1) throw new InvalidOperationException("The selected active session is no longer present on the router.");
        await ExecuteAsync(RouterOsCommands.RemoveHotspotSession(routerItemId), cancellationToken);
        var remaining = await QueryAsync(new[] { "/ip/hotspot/active/print", $"?=.id={routerItemId}" }, cancellationToken);
        if (remaining.Count != 0)
            throw new InvalidOperationException("RouterOS still reports the hotspot session as active after disconnect.");
    }

    public async Task<Dictionary<string, string>> ReadInterfaceTrafficAsync(string interfaceName, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(interfaceName) || interfaceName.Any(char.IsControl))
            throw new ArgumentException("Interface name is invalid.", nameof(interfaceName));
        var rows = await QueryAsync(new[] { "/interface/monitor-traffic", $"=interface={interfaceName}", "=once=" }, cancellationToken);
        return rows.FirstOrDefault() ?? throw new InvalidOperationException("RouterOS did not return interface traffic counters.");
    }

    private async Task<RouterInterface> QueryInterfaceAsync(string routerItemId, CancellationToken token)
    {
        var rows = await QueryAsync(new[] { "/interface/print", $"?=.id={routerItemId}" }, token);
        var row = rows.SingleOrDefault() ?? throw new InvalidOperationException($"RouterOS interface '{routerItemId}' was not returned after the operation.");
        return new RouterInterface(Value(row, ".id", ""), Value(row, "name", ""), Value(row, "type", ""), Value(row, "running", "false"), Value(row, "disabled", "false"));
    }

    private static bool IsStaticDhcpLease(IReadOnlyDictionary<string, string> lease)
    {
        var addressType = Value(lease, "address-type", "");
        if (string.Equals(addressType, "static", StringComparison.OrdinalIgnoreCase)) return true;
        if (string.Equals(addressType, "dynamic", StringComparison.OrdinalIgnoreCase)) return false;
        var dynamic = Value(lease, "dynamic", Value(lease, ".dynamic", "unknown"));
        return dynamic.Equals("false", StringComparison.OrdinalIgnoreCase) || dynamic.Equals("no", StringComparison.OrdinalIgnoreCase);
    }

    private async Task ExecuteAsync(IEnumerable<string> sentence, CancellationToken token)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(10));
        var requestToken = timeout.Token;
        await _requestLock.WaitAsync(requestToken);
        try
        {
            await WriteSentenceAsync(sentence, requestToken);
            while (true)
            {
                var response = await ReadSentenceAsync(requestToken);
                if (response.Count == 0) continue;
                if (response[0] == "!done") return;
                if (response[0] is "!trap" or "!fatal")
                    throw new RouterOsApiException(Value(ParseWords(response.Skip(1)), "message", "RouterOS rejected the configuration operation."));
            }
        }
        finally
        {
            _requestLock.Release();
        }
    }

    public ValueTask DisposeAsync()
    {
        _stream.Dispose();
        _tcp.Dispose();
        return ValueTask.CompletedTask;
    }

    private async Task<Dictionary<string, string>> QueryOneAsync(string command, CancellationToken token)
    {
        var rows = await QueryAsync(command, token);
        return rows.FirstOrDefault() ?? new Dictionary<string, string>();
    }

    private async Task<IReadOnlyList<Dictionary<string, string>>> QueryAsync(string command, CancellationToken token)
        => await QueryAsync(new[] { command }, token);

    private async Task<IReadOnlyList<Dictionary<string, string>>> QueryAsync(IEnumerable<string> sentence, CancellationToken token)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(TimeSpan.FromSeconds(10));
        var requestToken = timeout.Token;
        await _requestLock.WaitAsync(requestToken);
        try
        {
            await WriteSentenceAsync(sentence, requestToken);
            var rows = new List<Dictionary<string, string>>();
            while (true)
            {
                var response = await ReadSentenceAsync(requestToken);
                if (response.Count == 0) continue;
                if (response[0] == "!re")
                    rows.Add(ParseWords(response.Skip(1)));
                else if (response[0] == "!done")
                    return rows;
                else if (response[0] is "!trap" or "!fatal")
                    throw new RouterOsApiException(Value(ParseWords(response.Skip(1)), "message", "RouterOS rejected the request."));
            }
        }
        finally
        {
            _requestLock.Release();
        }
    }

    private async Task ReadCompletionAsync(CancellationToken token)
    {
        while (true)
        {
            var sentence = await ReadSentenceAsync(token);
            if (sentence.Count == 0) continue;
            if (sentence[0] == "!done") return;
            if (sentence[0] is "!trap" or "!fatal")
                throw new RouterOsAuthenticationException(Value(ParseWords(sentence.Skip(1)), "message", "RouterOS rejected the supplied credentials."));
        }
    }

    private async Task WriteSentenceAsync(IEnumerable<string> words, CancellationToken token)
    {
        var sentence = RouterOsProtocol.EncodeSentence(words);
        if (sentence.Length > MaximumSentenceBytes) throw new InvalidDataException("RouterOS API sentence exceeds the allowed size.");
        await _stream.WriteAsync(sentence, token);
        await _stream.FlushAsync(token);
    }

    private async Task<List<string>> ReadSentenceAsync(CancellationToken token)
    {
        var words = new List<string>();
        while (true)
        {
            var first = new byte[1];
            await ReadExactlyAsync(first, token);
            if (first[0] == 0) return words;
            var length = await ReadLengthAsync(first[0], token);
            if (length > MaximumSentenceBytes) throw new InvalidDataException("RouterOS API sentence exceeds the allowed size.");
            var bytes = new byte[length];
            await ReadExactlyAsync(bytes, token);
            words.Add(Encoding.UTF8.GetString(bytes));
        }
    }

    private async Task ReadExactlyAsync(Memory<byte> buffer, CancellationToken token)
    {
        var offset = 0;
        while (offset < buffer.Length)
        {
            var read = await _stream.ReadAsync(buffer[offset..], token);
            if (read == 0) throw new IOException("Router closed the API connection.");
            offset += read;
        }
    }

    private async Task<int> ReadLengthAsync(byte first, CancellationToken token)
    {
        var prefix = new byte[RouterOsProtocol.GetLengthFieldSize(first)];
        prefix[0] = first;
        if (prefix.Length > 1)
            await ReadExactlyAsync(prefix.AsMemory(1), token);
        if (!RouterOsProtocol.TryDecodeLength(prefix, out var length, out _))
            throw new InvalidDataException("RouterOS API length field ended unexpectedly.");
        return length;
    }

    private static Dictionary<string, string> ParseWords(IEnumerable<string> words) => RouterOsProtocol.ParseWords(words);

    private static string Value(IReadOnlyDictionary<string, string> row, string key, string fallback) => row.TryGetValue(key, out var value) ? value : fallback;
}