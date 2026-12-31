using System.Net;
using System.Net.Sockets;
using MATRIX.Desktop.Services;
using Microsoft.Data.Sqlite;

namespace MATRIX.Network.Tests;

public class NetworkServiceTests
{
    [Fact]
    public void CalculateIpv4Slash24_ReturnsNetworkAndUsableRange()
    {
        var result = Ipv4SubnetCalculator.Calculate(IPAddress.Parse("192.168.6.27"), 24);

        Assert.Equal("192.168.6.0", result.Network);
        Assert.Equal("255.255.255.0", result.Netmask);
        Assert.Equal("192.168.6.1", result.FirstHost);
        Assert.Equal("192.168.6.254", result.LastHost);
        Assert.Equal("192.168.6.255", result.Broadcast);
        Assert.Equal(254UL, result.UsableHostCount);
    }

    [Theory]
    [InlineData("10.0.0.1", 31, "10.0.0.0", "10.0.0.1", 0UL)]
    [InlineData("10.0.0.1", 32, "10.0.0.1", "10.0.0.1", 0UL)]
    public void CalculateSmallIpv4Prefixes_HandlesPointToPointAndSingleHost(string address, int prefix, string network, string broadcast, ulong hosts)
    {
        var result = Ipv4SubnetCalculator.Calculate(IPAddress.Parse(address), prefix);

        Assert.Equal(network, result.Network);
        Assert.Equal(broadcast, result.Broadcast);
        Assert.Equal(hosts, result.UsableHostCount);
        Assert.Null(result.FirstHost);
    }

    [Fact]
    public void CredentialProtection_RoundTripsForCurrentUser()
    {
        const string secret = "router-test-secret";

        var protectedValue = CredentialProtector.Protect(secret);

        Assert.NotEqual(System.Text.Encoding.UTF8.GetBytes(secret), protectedValue);
        Assert.Equal(secret, CredentialProtector.Unprotect(protectedValue));
    }

    [Fact]
    public void Calculate_RejectsNonIpv4Address()
    {
        Assert.Throws<ArgumentException>(() => Ipv4SubnetCalculator.Calculate(IPAddress.IPv6Loopback, 64));
    }

    [Fact]
    public void BuildPrivateAddressRange_ReturnsBoundedAddressesWithinSinglePrivateSlash24()
    {
        var result = NetworkServices.BuildPrivateAddressRange("192.168.6.10", "192.168.6.12");

        Assert.Equal(new[] { "192.168.6.10", "192.168.6.11", "192.168.6.12" }, result.Select(address => address.ToString()));
    }

    [Fact]
    public void BuildPrivateCidrRange_ReturnsOnlySlash24UsableHosts()
    {
        var result = NetworkServices.BuildPrivateCidrRange("192.168.6.0/24");

        Assert.Equal(254, result.Count);
        Assert.Equal("192.168.6.1", result[0].ToString());
        Assert.Equal("192.168.6.254", result[^1].ToString());
    }

    [Theory]
    [InlineData("8.8.8.0/24")]
    [InlineData("192.168.0.0/23")]
    [InlineData("not-a-range")]
    public void BuildPrivateCidrRange_RejectsPublicMalformedAndOversizedRanges(string cidr)
    {
        Assert.Throws<ArgumentException>(() => NetworkServices.BuildPrivateCidrRange(cidr));
    }

    [Theory]
    [InlineData("8.8.8.1", "8.8.8.2")]
    [InlineData("192.168.1.1", "192.168.2.1")]
    [InlineData("192.168.1.5", "192.168.1.4")]
    [InlineData("192.168.1.1", "192.168.1.255")]
    public void BuildPrivateAddressRange_RejectsOutOfScopeOrOversizedRanges(string start, string end)
    {
        Assert.Throws<ArgumentException>(() => NetworkServices.BuildPrivateAddressRange(start, end));
    }

    [Fact]
    public void LatencySummary_ReportsLossAndMeanAbsoluteJitterFromRealSamples()
    {
        var result = LatencyMetrics.Summarize(new long?[] { 10, 20, null, 30 });

        Assert.Equal(4, result.Sent);
        Assert.Equal(3, result.Received);
        Assert.Equal(25, result.PacketLossPercent);
        Assert.Equal(10, result.MinimumMs);
        Assert.Equal(20, result.AverageMs);
        Assert.Equal(30, result.MaximumMs);
        Assert.Equal(10, result.JitterMs);
    }

    [Fact]
    public void LatencySummary_AllLossHasNoLatencyOrJitterEstimate()
    {
        var result = LatencyMetrics.Summarize(new long?[] { null, null });

        Assert.Equal(100, result.PacketLossPercent);
        Assert.Null(result.AverageMs);
        Assert.Null(result.JitterMs);
    }

    [Fact]
    public void WakeOnLanPacket_ContainsSixSyncBytesAndSixteenMacRepeats()
    {
        var packet = NetworkServices.BuildWakeOnLanPacket("00:11:22:33:44:55");

        Assert.Equal(102, packet.Length);
        Assert.All(packet.Take(6), value => Assert.Equal(0xFF, value));
        var expectedMac = new byte[] { 0x00, 0x11, 0x22, 0x33, 0x44, 0x55 };
        for (var index = 0; index < 16; index++)
            Assert.Equal(expectedMac, packet.Skip(6 + index * 6).Take(6));
    }

    [Theory]
    [InlineData("00:11:22:33:44:5G")]
    [InlineData("00:11:22:33:44")]
    [InlineData("xx:11:22:33:44:55")]
    public void WakeOnLanPacket_RejectsMalformedMac(string macAddress)
    {
        Assert.Throws<ArgumentException>(() => NetworkServices.BuildWakeOnLanPacket(macAddress));
    }

    [Fact]
    public async Task WakeOnLan_RejectsNonBroadcastTargetBeforeSending()
    {
        await Assert.ThrowsAsync<ArgumentException>(() => NetworkServices.SendWakeOnLanAsync("00:11:22:33:44:55", IPAddress.Parse("192.168.1.10")));
    }

    [Fact]
    public void ActiveTcpConnections_ReturnsSnapshotWithoutAssumingRemoteRouterState()
    {
        var connections = NetworkServices.GetActiveTcpConnections();

        Assert.NotNull(connections);
        Assert.All(connections, connection =>
        {
            Assert.False(string.IsNullOrWhiteSpace(connection.LocalEndpoint));
            Assert.False(string.IsNullOrWhiteSpace(connection.RemoteEndpoint));
            Assert.False(string.IsNullOrWhiteSpace(connection.State));
        });
    }

    [Fact]
    public async Task TcpPortScannerFindsAnExplicitLoopbackListener()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;

        var result = await NetworkServices.ScanTcpPortsAsync("127.0.0.1", port, port);

        var scan = Assert.Single(result);
        Assert.Equal(port, scan.Port);
        Assert.Equal("Open", scan.State);
        Assert.Equal("Unknown", scan.Service);
        Assert.NotNull(scan.ResponseTimeMs);
    }

    [Fact]
    public async Task TcpPortScannerHonorsRangeAndConcurrencyLimits()
    {
        await Assert.ThrowsAsync<ArgumentException>(() => NetworkServices.ScanTcpPortsAsync("127.0.0.1", 1, 257));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => NetworkServices.ScanTcpPortsAsync("127.0.0.1", 80, 79));
        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() => NetworkServices.ScanTcpPortsAsync("127.0.0.1", 80, 80, maxConcurrency: 33));
    }

    [Theory]
    [InlineData(22, "SSH")]
    [InlineData(443, "HTTPS")]
    [InlineData(8729, "MikroTik API-SSL")]
    [InlineData(12345, "Unknown")]
    public void TcpPortScannerNamesCommonServices(int port, string expected)
    {
        Assert.Equal(expected, NetworkServices.GetCommonTcpServiceName(port));
    }

    [Theory]
    [InlineData(0, "00")]
    [InlineData(127, "7F")]
    [InlineData(128, "8080")]
    [InlineData(16383, "BFFF")]
    [InlineData(16384, "C04000")]
    [InlineData(2097151, "DFFFFF")]
    [InlineData(2097152, "E0200000")]
    [InlineData(268435455, "EFFFFFFF")]
    [InlineData(268435456, "F010000000")]
    public void RouterOsLengthEncoding_RoundTripsBoundaryValues(int value, string expectedHex)
    {
        var encoded = RouterOsProtocol.EncodeLength(value);

        Assert.Equal(expectedHex, Convert.ToHexString(encoded));
        Assert.True(RouterOsProtocol.TryDecodeLength(encoded, out var decoded, out var consumed));
        Assert.Equal(value, decoded);
        Assert.Equal(encoded.Length, consumed);
    }

    [Fact]
    public void RouterOsResponse_ParsesReplyWordsAndPreservesEqualsInValues()
    {
        var response = RouterOsProtocol.ParseResponse(new[] { "!re", "=name=bridge=main", "=running=true", "unparsed" });

        Assert.Equal("!re", response.Kind);
        Assert.Equal("bridge=main", response.Values["name"]);
        Assert.Equal("true", response.Values["running"]);
        Assert.False(response.Values.ContainsKey("unparsed"));
    }

    [Fact]
    public void RouterOsLengthDecoder_RejectsReservedPrefixes()
    {
        Assert.Throws<InvalidDataException>(() => RouterOsProtocol.GetLengthFieldSize(0xF1));
    }

    [Theory]
    [InlineData("127.0.0.1", "admin\nuser", "secret")]
    [InlineData("127.0.0.1", "admin", "secret\nword")]
    [InlineData("127.0.0.1\n", "admin", "secret")]
    public async Task RouterOsConnection_RejectsControlCharactersBeforeNetworkAccess(string host, string username, string password)
    {
        await Assert.ThrowsAsync<ArgumentException>(() => RouterOsApiClient.ConnectAsync(host, 8729, username, password));
    }

    [Fact]
    public void LocalDatabase_ExplicitDeviceRegistrationPersistsAndRejectsDuplicateAddress()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-test-{Guid.NewGuid():N}.db");
        try
        {
            var host = new DiscoveredHost("192.168.10.25", "printer.local", "00:11:22:33:44:55", 3, "Online");
            var database = new LocalDatabase(path);

            Assert.True(database.RegisterDevice(host, "Printer", "Office"));
            Assert.False(database.RegisterDevice(host, "Printer", "Duplicate"));
            var registered = Assert.Single(database.GetRegisteredDevices());
            database.UpdateRegisteredDevice(registered.Id, "Office printer", "Printer", "North room");

            var reopened = new LocalDatabase(path);
            var saved = Assert.Single(reopened.GetRegisteredDevices());
            Assert.Equal(host.Address, saved.Address);
            Assert.Equal(host.MacAddress, saved.MacAddress);
            Assert.Equal("Office printer", saved.Hostname);
            Assert.Equal("Printer", saved.DeviceType);
            Assert.Equal("North room", saved.Notes);

            reopened.ForgetDevice(saved.Id);
            Assert.Empty(new LocalDatabase(path).GetRegisteredDevices());
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_DeviceObservationsTrackSeenHistoryWithoutInventingOfflineState()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-device-history-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.RecordDeviceObservations(new[] { new DiscoveredHost("192.168.10.25", "printer", "00:11:22:33:44:55", 4, "Online") });
            var first = Assert.Single(database.GetDeviceObservations());
            database.RecordDeviceObservations(new[] { new DiscoveredHost("192.168.10.25", "printer", "00:11:22:33:44:55", 6, "Online") });

            var updated = Assert.Single(database.GetDeviceObservations());
            Assert.Equal(first.FirstSeen, updated.FirstSeen);
            Assert.True(updated.LastSeen >= first.LastSeen);
            Assert.Equal(2, updated.SeenCount);
            Assert.Equal("Online", updated.Status);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_PersistsCustomersAndGeneratesUniqueVouchers()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-customer-voucher-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            var business = new LocalBusiness("tenant-a", "Tenant A", "KES", DateTime.UtcNow);
            database.SaveBusiness(business);
            database.SaveBusinessPackage(new BusinessPackage(0, business.Id, "Daily", "24 hour access", 100m, "KES", 1440, 5000, 2000, null, 1, "default", "192.168.88.1", true));
            var package = Assert.Single(database.GetBusinessPackages(business.Id));

            var customer = database.SaveCustomer(business.Id, "Amina", "+254700000000", "amina@example.com", "192.168.88.1");
            Assert.Equal("Amina", customer.Name);
            Assert.Single(database.GetCustomers(business.Id));

            var first = database.GenerateVoucher(business.Id, package.Id, customer.Id);
            var second = database.GenerateVoucher(business.Id, package.Id, customer.Id);

            Assert.NotEqual(first.Code, second.Code);
            Assert.True(second.ExpiresAt > second.CreatedAt);
            Assert.Equal(2, database.GetVouchers(business.Id).Count);

            database.SetVoucherStatus(first.Id, "Revoked");
            Assert.Contains(database.GetVouchers(business.Id), voucher => voucher.Id == first.Id && voucher.Status == "Revoked");
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void DeviceObservation_StaleThenRediscoveryPreservesHistory()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-device-state-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.RecordDeviceObservations(new[] { new DiscoveredHost("192.168.10.25", "printer", "00:11:22:33:44:55", 4, "Online") });
            using (var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path }.ToString()))
            {
                connection.Open();
                using var command = connection.CreateCommand();
                command.CommandText = "UPDATE DeviceObservations SET LastSeen=$old WHERE Address='192.168.10.25'";
                command.Parameters.AddWithValue("$old", DateTime.UtcNow.AddMinutes(-5).ToString("O"));
                command.ExecuteNonQuery();
            }

            var stale = database.MarkStaleDeviceObservations(TimeSpan.FromMinutes(1));
            Assert.Contains(stale, item => item.Address == "192.168.10.25" && item.Status == "Unseen (stale)");

            database.RecordDeviceObservations(new[] { new DiscoveredHost("192.168.10.25", "printer", "00:11:22:33:44:55", 3, "Online") });
            var rediscovered = Assert.Single(database.GetDeviceObservations());

            Assert.Equal("Online", rediscovered.Status);
            Assert.Equal(2, rediscovered.SeenCount);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void NetworkInterfaceInventory_IncludesIpv6AndGatewayMetadata()
    {
        var interfaces = NetworkServices.GetInterfaces();

        Assert.All(interfaces, item =>
        {
            Assert.False(string.IsNullOrWhiteSpace(item.Name));
            Assert.NotNull(item.Ipv6Addresses);
            Assert.NotNull(item.Gateways);
        });
    }

    [Fact]
    public void LocalDatabase_MonitoringAlertDeduplicatesAndRecovers()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-monitoring-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            var target = database.SaveMonitoringTarget(new MonitoringTargetRecord("", "Gateway", "192.168.88.1", "Gateway", 30, 100, 5, true, DateTime.UtcNow));

            database.RecordMonitoringSample(target, false, null, 100, "Gateway unavailable.");
            database.RecordMonitoringSample(target, false, null, 100, "Gateway unavailable.");

            var openAlerts = database.GetMonitoringAlerts(false);
            Assert.Single(openAlerts);

            database.RecordMonitoringSample(target, true, 12, 0, null);

            var recovered = Assert.Single(database.GetMonitoringAlerts(true).Where(alert => alert.RecoveredAt is not null));
            Assert.Contains("Recovered", recovered.Message);
            Assert.Empty(database.GetMonitoringAlerts(false));
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_PrunesMonitoringHistoryByAgeAndCount()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-monitor-retention-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            var target = database.SaveMonitoringTarget(new MonitoringTargetRecord("", "Gateway", "192.168.88.1", "Gateway", 30, 100, 5, true, DateTime.UtcNow));
            for (var index = 0; index < 125; index++)
                database.RecordMonitoringSample(target, true, 10, 0, null);

            var removed = database.PruneMonitoringHistory(TimeSpan.FromDays(30), 100);

            Assert.True(removed >= 25);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void ConnectorCommandLedger_PersistsAndDeduplicatesByCommandId()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-command-ledger-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.StartConnectorCommand("command-1", "agent-a", "router-a", "hotspot.disconnect.user", "{\"username\":\"guest\"}");
            database.StartConnectorCommand("command-1", "agent-a", "router-a", "hotspot.disconnect.user", "{\"username\":\"different\"}");
            database.CompleteConnectorCommand("command-1", "succeeded", "{\"disconnected\":true}", null);

            var reopened = new LocalDatabase(path);
            var command = reopened.GetConnectorCommand("command-1");

            Assert.NotNull(command);
            Assert.Equal("succeeded", command!.Status);
            Assert.Contains("disconnected", command.Result);
            Assert.Contains("guest", command.Payload);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void MatrixConnectorCredentialStore_ProtectsAndRestoresEnrollmentToken()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-connector-{Guid.NewGuid():N}.dpapi");
        try
        {
            var store = new MatrixConnectorCredentialStore(path);
            store.Save(new MatrixConnectorCredentials("router-a", "MXA-ABC123", "enrollment-secret"));

            var restored = store.Load();
            Assert.Equal("router-a", restored?.RouterId);
            Assert.Equal("MXA-ABC123", restored?.AgentId);
            Assert.Equal("enrollment-secret", restored?.EnrollmentToken);
            Assert.True(File.ReadAllBytes(path).AsSpan().IndexOf(System.Text.Encoding.UTF8.GetBytes("enrollment-secret")) < 0);

            store.Delete();
            Assert.Null(store.Load());
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
        }
    }

    [Fact]
    public void RouterProfileRegistry_DpapiRoundTripDeduplicatesAndRemovesProfiles()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-router-registry-{Guid.NewGuid():N}.dpapi");
        try
        {
            var registry = new RouterProfileRegistryStore(path);
            var first = registry.Save("HQ Router", new RouterConnectionProfile("192.168.88.1", 8729, "admin", "secret", true));
            var updated = registry.Save("HQ Main", new RouterConnectionProfile("192.168.88.1", 8729, "admin", "rotated-secret", true));

            var profiles = registry.LoadAll();
            Assert.Single(profiles);
            Assert.Equal(first.Id, updated.Id);
            Assert.Equal("HQ Main", profiles[0].Name);
            Assert.Equal("rotated-secret", profiles[0].Connection.Password);
            Assert.True(File.ReadAllBytes(path).AsSpan().IndexOf(System.Text.Encoding.UTF8.GetBytes("rotated-secret")) < 0);

            registry.Remove(updated.Id);
            Assert.Empty(registry.LoadAll());
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
        }
    }

    [Fact]
    public async Task LiveChrApi_ReadBackIdentityVersionResourcesAndInterfaces()
    {
        if (!string.Equals(Environment.GetEnvironmentVariable("MATRIX_CHR_LIVE_TEST"), "1", StringComparison.Ordinal))
            return;

        var envPassword = ReadLocalEnvValue("ROUTER_PASSWORD");
        var envUsername = ReadLocalEnvValue("ROUTER_USERNAME") ?? "admin";
        var localProfile = new RouterProfileStore().Load();
        var candidates = new List<(string Username, string Password)>
        {
            (envUsername, envPassword ?? "")
        };
        if (localProfile is not null)
            candidates.Add((localProfile.Username, localProfile.Password));

        RouterSnapshot? snapshot = null;
        foreach (var candidate in candidates.Where(candidate => !string.IsNullOrWhiteSpace(candidate.Password)).Distinct())
        {
            try
            {
                await using var client = await RouterOsApiClient.ConnectAsync("192.168.56.2", 8728, candidate.Username, candidate.Password, useTls: false);
                snapshot = await client.ReadSnapshotAsync();
                break;
            }
            catch (RouterOsAuthenticationException)
            {
            }
        }

        Assert.NotNull(snapshot);
        Assert.NotEqual("Unknown", snapshot!.Identity);
        Assert.Matches(@"^7\.", snapshot.Version);
        Assert.NotEmpty(snapshot.Interfaces);
    }

    [Fact]
    public async Task LiveChrApi_RawCategoryReadback()
    {
        if (!string.Equals(Environment.GetEnvironmentVariable("MATRIX_CHR_LIVE_TEST"), "1", StringComparison.Ordinal))
            return;

        var password = ReadLocalEnvValue("ROUTER_PASSWORD") ?? throw new InvalidOperationException("ROUTER_PASSWORD is not configured locally.");
        var username = ReadLocalEnvValue("ROUTER_USERNAME") ?? "admin";
        await using var client = await RouterOsApiClient.ConnectAsync("192.168.56.2", 8728, username, password, useTls: false);

        var report = new Dictionary<string, object>
        {
            ["Services"] = (await client.ReadServicesAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["Certificates"] = (await client.ReadCertificatesAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["DhcpServers"] = (await client.ReadDhcpServersAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["DhcpNetworks"] = (await client.ReadDhcpNetworksAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["DhcpPools"] = (await client.ReadDhcpPoolsAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["Routes"] = (await client.ReadRoutesAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["Firewall"] = (await client.ReadFirewallRulesAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["Nat"] = (await client.ReadNatRulesAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["SimpleQueues"] = (await client.ReadSimpleQueuesAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray(),
            ["QueueTrees"] = (await client.ReadQueueTreesAsync()).Select(row => (object)new Dictionary<string,string>(row)).ToArray()
        };
        await File.WriteAllTextAsync(Path.Combine(Path.GetTempPath(), "matrix-chr-raw-readback.json"), System.Text.Json.JsonSerializer.Serialize(report, new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
    }

    [Fact]
    public async Task LiveChrApi_ReadBackOperationalInventory()
    {
        if (!string.Equals(Environment.GetEnvironmentVariable("MATRIX_CHR_LIVE_TEST"), "1", StringComparison.Ordinal))
            return;

        var password = ReadLocalEnvValue("ROUTER_PASSWORD") ?? throw new InvalidOperationException("ROUTER_PASSWORD is not configured locally.");
        var username = ReadLocalEnvValue("ROUTER_USERNAME") ?? "admin";
        await using var client = await RouterOsApiClient.ConnectAsync("192.168.56.2", 8728, username, password, useTls: false);

        var snapshot = await client.ReadSnapshotAsync();
        var capabilities = await client.ReadCapabilitiesAsync();

        async Task<IReadOnlyList<Dictionary<string, string>>> TryReadAsync(Func<CancellationToken, Task<IReadOnlyList<Dictionary<string, string>>>> read)
        {
            try { return await read(CancellationToken.None); }
            catch (RouterOsApiException) { return Array.Empty<Dictionary<string, string>>(); }
        }

        var services = await TryReadAsync(token => client.ReadServicesAsync(token));
        var certificates = await TryReadAsync(token => client.ReadCertificatesAsync(token));
        var dhcpServers = await TryReadAsync(token => client.ReadDhcpServersAsync(token));
        var dhcpNetworks = await TryReadAsync(token => client.ReadDhcpNetworksAsync(token));
        var pools = await TryReadAsync(token => client.ReadDhcpPoolsAsync(token));
        var leases = await TryReadAsync(token => client.ReadDhcpLeasesAsync(token));
        var routes = await TryReadAsync(token => client.ReadRoutesAsync(token));
        var firewall = await TryReadAsync(token => client.ReadFirewallRulesAsync(token));
        var nat = await TryReadAsync(token => client.ReadNatRulesAsync(token));
        var queues = await TryReadAsync(token => client.ReadSimpleQueuesAsync(token));
        var queueTrees = await TryReadAsync(token => client.ReadQueueTreesAsync(token));
        var hotspotProfiles = await TryReadAsync(token => client.ReadHotspotProfilesAsync(token));
        var hotspotUsers = await TryReadAsync(token => client.ReadHotspotUsersAsync(token));
        var hotspotSessions = await TryReadAsync(token => client.ReadHotspotSessionsAsync(token));

        var report = new
        {
            CheckedAtUtc = DateTime.UtcNow,
            Address = "192.168.56.2",
            ApiPort = 8728,
            ApiSslPort = 8729,
            Snapshot = snapshot,
            Capabilities = capabilities,
            Services = services,
            Certificates = certificates,
            DhcpServers = dhcpServers,
            DhcpNetworks = dhcpNetworks,
            Pools = pools,
            Leases = leases,
            Routes = routes,
            Firewall = firewall,
            Nat = nat,
            Queues = queues,
            QueueTrees = queueTrees,
            HotspotProfiles = hotspotProfiles,
            HotspotUsers = hotspotUsers,
            HotspotSessions = hotspotSessions
        };
        var reportPath = Path.Combine(Path.GetTempPath(), "matrix-chr-live-inventory.json");
        await File.WriteAllTextAsync(reportPath, System.Text.Json.JsonSerializer.Serialize(report, new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));

        Assert.NotEqual("Unknown", snapshot.Identity);
        Assert.Matches(@"^7\.", snapshot.Version);
        Assert.True(snapshot.Interfaces.Count >= 0);
    }

    [Fact]
    public async Task LiveChrApi_ConfigureApiSslWithVerifiedCertificate()
    {
        if (!string.Equals(Environment.GetEnvironmentVariable("MATRIX_CHR_LIVE_TEST"), "1", StringComparison.Ordinal))
            return;

        var password = ReadLocalEnvValue("ROUTER_PASSWORD") ?? throw new InvalidOperationException("ROUTER_PASSWORD is not configured locally.");
        var username = ReadLocalEnvValue("ROUTER_USERNAME") ?? "admin";
        await using var client = await RouterOsApiClient.ConnectAsync("192.168.56.2", 8728, username, password, useTls: false);

        var backupName = $"matrix-pre-api-ssl-{DateTime.UtcNow:yyyyMMdd-HHmmss}";
        await client.CreateBinaryBackupAsync(backupName);

        var certificate = await client.EnsureApiSslCertificateAsync("matrix-chr-api-ssl", "192.168.56.2", "192.168.56.2", 365);
        var service = await client.EnableApiSslAsync("matrix-chr-api-ssl", "192.168.56.1/32");

        Assert.Equal("matrix-chr-api-ssl", certificate.GetValueOrDefault("name", ""));
        Assert.Equal("matrix-chr-api-ssl", service.GetValueOrDefault("certificate", ""));
        Assert.Equal("false", service.GetValueOrDefault("disabled", "true"));
        Assert.Equal("192.168.56.1/32", service.GetValueOrDefault("available-from", ""));
    }

    [Fact]
    public async Task LiveChrApiSsl_CertificateValidationIsNotBypassed()
    {
        if (!string.Equals(Environment.GetEnvironmentVariable("MATRIX_CHR_LIVE_TEST"), "1", StringComparison.Ordinal))
            return;

        var password = ReadLocalEnvValue("ROUTER_PASSWORD") ?? throw new InvalidOperationException("ROUTER_PASSWORD is not configured locally.");
        var username = ReadLocalEnvValue("ROUTER_USERNAME") ?? "admin";

        try
        {
            await using var client = await RouterOsApiClient.ConnectAsync("192.168.56.2", 8729, username, password, useTls: true);
            var snapshot = await client.ReadSnapshotAsync();
            Assert.NotEqual("Unknown", snapshot.Identity);
        }
        catch (Exception exception)
        {
            throw new InvalidOperationException($"API_SSL_OUTCOME={exception.GetType().Name}", exception);
        }
    }

    [Fact]
    public void RouterOsChallengeResponse_UsesLowercaseMd5HexFormat()
    {
        var response = RouterOsApiClient.BuildChallengeResponse("router-password", "0123456789abcdef");

        Assert.Equal(32, response.Length);
        Assert.Equal(response, response.ToLowerInvariant());
        Assert.All(response, character => Assert.Contains(character, "0123456789abcdef"));
    }

    [Fact]
    public void RouterProfileStore_PersistsApiAndApiSslTransportMode()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-router-mode-{Guid.NewGuid():N}.dpapi");
        try
        {
            var store = new RouterProfileStore(path);
            store.Save(new RouterConnectionProfile("192.168.88.1", 8728, "admin", "secret", false));

            var restored = store.Load();

            Assert.NotNull(restored);
            Assert.False(restored!.UseTls);
            Assert.Equal(8728, restored.Port);
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
        }
    }

    [Fact]
    public void RouterOsEnableCommand_UsesFixedCommandAndItemId()
    {
        Assert.Equal(new[] { "/interface/enable", "=.id=*3" }, RouterOsCommands.SetInterfaceEnabled("*3", true));
        Assert.Equal(new[] { "/interface/disable", "=.id=*3" }, RouterOsCommands.SetInterfaceEnabled("*3", false));
    }

    [Fact]
    public void RouterOsRenameCommand_ValidatesNameAndKeepsItAsOneApiWord()
    {
        Assert.Equal(new[] { "/interface/set", "=.id=*8", "=name=office uplink" }, RouterOsCommands.RenameInterface("*8", "office uplink"));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.RenameInterface("*8", "bad\nname"));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.SetInterfaceEnabled("*2\n/interface/remove", true));
    }

    [Fact]
    public void RouterProfileStore_ProtectsAndRestoresProfileForCurrentUser()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-router-{Guid.NewGuid():N}.dpapi");
        try
        {
            var store = new RouterProfileStore(path);
            var profile = new RouterConnectionProfile("192.168.88.1", 8729, "netadmin", "secret phrase");

            store.Save(profile);

            Assert.Equal(profile, store.Load());
            Assert.NotEqual(System.Text.Encoding.UTF8.GetBytes("secret phrase"), File.ReadAllBytes(path));
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
        }
    }

    [Fact]
    public void RouterProfileStore_ReadsPreviouslyProtectedNewlineProfile()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-router-legacy-{Guid.NewGuid():N}.dpapi");
        try
        {
            File.WriteAllBytes(path, CredentialProtector.Protect("192.168.88.1\n8729\nadmin\nold-secret"));

            var profile = new RouterProfileStore(path).Load();

            Assert.Equal(new RouterConnectionProfile("192.168.88.1", 8729, "admin", "old-secret"), profile);
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
        }
    }

    [Fact]
    public void LocalDatabase_BusinessPackagesAreIsolatedByBusiness()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-business-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.SaveBusiness(new LocalBusiness("business-a", "Cafe A", "KES", DateTime.UtcNow));
            database.SaveBusiness(new LocalBusiness("business-b", "Cafe B", "KES", DateTime.UtcNow));
            database.SaveBusinessPackage(new BusinessPackage(0, "business-a", "1 Hour", "A access", 10, "KES", 60, 5000, 2000, null, 1, "hourly", "192.168.10.1", true));
            database.SaveBusinessPackage(new BusinessPackage(0, "business-b", "1 Hour", "B access", 20, "KES", 60, 3000, 1000, null, 1, "hourly", "192.168.20.1", false));

            var packageA = Assert.Single(database.GetBusinessPackages("business-a"));
            var packageB = Assert.Single(database.GetBusinessPackages("business-b"));
            Assert.Equal("A access", packageA.Description);
            Assert.Equal("B access", packageB.Description);
            Assert.NotEqual(packageA.Price, packageB.Price);

            database.DeleteBusinessPackage(packageA.Id, "business-b");

            Assert.Single(database.GetBusinessPackages("business-a"));
            Assert.Single(database.GetBusinessPackages("business-b"));
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_EditingPackageByIdRenamesInsteadOfDuplicating()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-package-edit-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            var original = new BusinessPackage(0, "local-default", "1 Hour", "", 10, "KES", 60, 5000, 2000, null, 1, "hourly", null, false);
            database.SaveBusinessPackage(original);
            var saved = Assert.Single(database.GetBusinessPackages("local-default"));

            database.SaveBusinessPackage(saved with { Name = "2 Hours", ValidityMinutes = 120, Price = 18 });

            var updated = Assert.Single(database.GetBusinessPackages("local-default"));
            Assert.Equal(saved.Id, updated.Id);
            Assert.Equal("2 Hours", updated.Name);
            Assert.Equal(18m, updated.Price);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void MerchantPaymentSettingsStore_IsolatesAndEncryptsBusinessCredentials()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-payment-{Guid.NewGuid():N}.dpapi");
        try
        {
            var store = new MerchantPaymentSettingsStore(path);
            store.Save(new MerchantPaymentSettings("business-a", MerchantPaymentMethod.DarajaPaybill, "", "123456", "A-REF", "123456", "key-a", "secret-a", "pass-a", "https://matrix.example.test/callback/a", "", DateTime.UtcNow));
            store.Save(new MerchantPaymentSettings("business-b", MerchantPaymentMethod.DarajaTill, "654321", "", "B-REF", "654321", "key-b", "secret-b", "pass-b", "https://matrix.example.test/callback/b", "", DateTime.UtcNow));

            Assert.Equal("secret-a", store.Load("business-a")?.ConsumerSecret);
            Assert.Equal("secret-b", store.Load("business-b")?.ConsumerSecret);
            var ciphertext = File.ReadAllBytes(path);
            Assert.True(ciphertext.AsSpan().IndexOf(System.Text.Encoding.UTF8.GetBytes("secret-a")) < 0);
            Assert.True(ciphertext.AsSpan().IndexOf(System.Text.Encoding.UTF8.GetBytes("secret-b")) < 0);
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
        }
    }

    [Fact]
    public void MerchantPaymentSettingsReadiness_DoesNotMarkMissingDarajaAsReady()
    {
        var settings = new MerchantPaymentSettings("business-a", MerchantPaymentMethod.DarajaPaybill, "", "123456", "REF", "123456", "", "", "", "", "", DateTime.UtcNow);

        Assert.Contains("PENDING CONFIGURATION", MerchantPaymentSettingsStore.GetReadiness(settings));
        Assert.Throws<ArgumentException>(() => new MerchantPaymentSettingsStore(Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".dpapi")).Save(settings));
    }

    [Fact]
    public void LocalDatabase_SyncOutboxIsIdempotentAndRequiresAcknowledgement()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-outbox-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            Assert.True(database.QueueSyncEvent("event-1", "local-default", "PackageChanged", "{\"name\":\"1 Hour\"}"));
            Assert.False(database.QueueSyncEvent("event-1", "local-default", "PackageChanged", "different payload"));
            Assert.Single(database.GetSyncOutbox());

            database.RecordSyncFailure("event-1", "offline");
            var retried = Assert.Single(database.GetSyncOutbox());
            Assert.Equal(1, retried.Attempts);
            Assert.Equal("offline", retried.LastError);
            Assert.Equal("Pending", retried.Status);

            database.MarkSyncEventDelivered("event-1");
            Assert.Equal("Delivered", Assert.Single(database.GetSyncOutbox()).Status);
            Assert.Throws<InvalidOperationException>(() => database.MarkSyncEventDelivered("event-1"));
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_SyncOutboxStopsRetryingAfterConfiguredLimit()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-outbox-failed-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.QueueSyncEvent("event-fail", null, "RouterStatus", "{}");

            database.RecordSyncFailure("event-fail", "not authorized", maxAttempts: 1);

            var failed = Assert.Single(database.GetSyncOutbox());
            Assert.Equal(1, failed.Attempts);
            Assert.Equal("Failed", failed.Status);
            Assert.Throws<InvalidOperationException>(() => database.RecordSyncFailure("event-fail", "retry"));
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_PreferencesPersistAcrossInstances()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-preferences-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.SetPreference("sidebar.collapsed", "true");

            Assert.Equal("true", new LocalDatabase(path).GetPreference("sidebar.collapsed"));
            Assert.Null(database.GetPreference("not-set"));
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_EventWatermarkCountsOnlyEventsCreatedAfterLastRead()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-notification-events-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            var initialWatermark = database.GetLatestEventId();
            Assert.Equal(0, initialWatermark);
            Assert.Equal(0, database.GetEventCountAfter(initialWatermark));

            database.AddEvent("Discovery", "Local scan completed.");
            var readWatermark = database.GetLatestEventId();
            Assert.Equal(1, database.GetEventCountAfter(initialWatermark));
            Assert.Equal(0, database.GetEventCountAfter(readWatermark));

            database.AddEvent("RouterOS", "Router connected.");
            Assert.Equal(1, new LocalDatabase(path).GetEventCountAfter(readWatermark));
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_V3MigrationPreservesLegacyPackagesInDefaultBusiness()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-legacy-package-{Guid.NewGuid():N}.db");
        try
        {
            using (var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path }.ToString()))
            {
                connection.Open();
                using var command = connection.CreateCommand();
                command.CommandText = "CREATE TABLE Packages (Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT NOT NULL UNIQUE, Price TEXT NOT NULL, Currency TEXT NOT NULL, ValidityMinutes INTEGER NOT NULL, DownloadKbps INTEGER NOT NULL, UploadKbps INTEGER NOT NULL, Published INTEGER NOT NULL DEFAULT 0); INSERT INTO Packages (Name, Price, Currency, ValidityMinutes, DownloadKbps, UploadKbps, Published) VALUES ('Old Hour', '15', 'KES', 60, 4000, 1000, 1); PRAGMA user_version=1;";
                command.ExecuteNonQuery();
            }

            var migrated = new LocalDatabase(path).GetBusinessPackages("local-default");

            var package = Assert.Single(migrated);
            Assert.Equal("Old Hour", package.Name);
            Assert.Equal(15m, package.Price);
            Assert.True(package.IsActive);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public void LocalDatabase_BackupVerifiesAndRestoreCreatesEmergencySnapshot()
    {
        var folder = Path.Combine(Path.GetTempPath(), $"matrix-backup-{Guid.NewGuid():N}");
        var databasePath = Path.Combine(folder, "active.db");
        var backupPath = Path.Combine(folder, "backup.db");
        try
        {
            var database = new LocalDatabase(databasePath);
            database.SaveBusiness(new LocalBusiness("business-original", "Original", "KES", DateTime.UtcNow));
            Assert.Equal(backupPath, database.CreateBackup(backupPath));
            Assert.Equal("ok", database.VerifyBackup(backupPath));

            database.SaveBusiness(new LocalBusiness("business-after", "After backup", "KES", DateTime.UtcNow));
            var emergencyBackup = database.RestoreFromBackup(backupPath);

            Assert.True(File.Exists(emergencyBackup));
            Assert.Equal("ok", database.VerifyBackup(emergencyBackup));
            var restoredBusinesses = new LocalDatabase(databasePath).GetBusinesses();
            Assert.Contains(restoredBusinesses, business => business.Id == "business-original");
            Assert.DoesNotContain(restoredBusinesses, business => business.Id == "business-after");
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            if (Directory.Exists(folder)) Directory.Delete(folder, recursive: true);
        }
    }

    [Fact]
    public void PaymentLedger_ClaimsRemainPendingAndVerifiedCallbacksAreIdempotent()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-ledger-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.SaveBusiness(new LocalBusiness("business-b", "Cafe B", "KES", DateTime.UtcNow));
            database.SaveBusinessPackage(new BusinessPackage(0, "local-default", "Package A", "", 10, "KES", 60, 5000, 2000, null, 1, "hourly", "router-a", true));
            database.SaveBusinessPackage(new BusinessPackage(0, "business-b", "Package B", "", 20, "KES", 60, 3000, 1000, null, 1, "hourly", "router-b", true));
            var packageA = Assert.Single(database.GetBusinessPackages("local-default"));
            var packageB = Assert.Single(database.GetBusinessPackages("business-b"));
            var orderA = new PaymentOrder("order-a", "local-default", "customer-a", packageA.Id.ToString(), "router-a", 10, "KES");
            var orderB = new PaymentOrder("order-b", "business-b", "customer-b", packageB.Id.ToString(), "router-b", 20, "KES");
            Assert.Throws<InvalidOperationException>(() => database.CreatePaymentOrder(orderA with { Amount = 11 }));
            Assert.Throws<InvalidOperationException>(() => database.CreatePaymentOrder(orderA with { RouterId = "router-b" }));
            database.CreatePaymentOrder(orderA);
            database.CreatePaymentOrder(orderB);

            Assert.True(database.RecordCustomerPaymentClaim("order-a", "customer-a"));
            Assert.Equal(PaymentVerificationState.PendingVerification, database.GetPaymentOrder("order-a")?.State);

            var evidence = new ProviderPaymentEvidence("order-a", "local-default", "customer-a", packageA.Id.ToString(), "router-a", "Daraja", "mpesa-a", "callback-a", 10, "KES", "SUCCESS", true);
            Assert.Equal(PaymentVerificationState.Verified, database.ReconcileProviderEvidence(evidence).State);
            Assert.Equal(PaymentVerificationState.Verified, database.ReconcileProviderEvidence(evidence).State);
            Assert.Equal("mpesa-a", database.GetPaymentOrder("order-a")?.ProviderReference);
            Assert.Empty(database.GetPaymentOrders("business-c"));
            Assert.Equal("order-b", Assert.Single(database.GetPaymentOrders("business-b")).TransactionId);

            var wrongBusiness = evidence with { TransactionId = "order-b", BusinessId = "local-default", PackageId = packageA.Id.ToString(), CallbackId = "callback-b" };
            Assert.Equal(PaymentVerificationState.Rejected, database.ReconcileProviderEvidence(wrongBusiness).State);
            Assert.Equal(PaymentVerificationState.AwaitingPayment, database.GetPaymentOrder("order-b")?.State);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public async Task SyncDispatcherMarksDeliveredOnlyForExactAcknowledgement()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-dispatch-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.QueueSyncEvent("dispatch-ok", null, "RouterStatus", "{}");
            var transport = new FakeSyncTransport(new SyncAcknowledgement("dispatch-ok", true, null));
            var dispatcher = new SyncDispatchService(database, transport);

            var result = await dispatcher.DispatchDueAsync(DateTime.UtcNow.AddMinutes(1));

            Assert.Equal(1, result.Acknowledged);
            Assert.Equal("Delivered", Assert.Single(database.GetSyncOutbox()).Status);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    [Fact]
    public async Task SyncDispatcherDoesNotDeliverOnRejectedOrMismatchedAcknowledgement()
    {
        var path = Path.Combine(Path.GetTempPath(), $"matrix-dispatch-fail-{Guid.NewGuid():N}.db");
        try
        {
            var database = new LocalDatabase(path);
            database.QueueSyncEvent("dispatch-fail", null, "RouterStatus", "{}");
            var transport = new FakeSyncTransport(new SyncAcknowledgement("other-event", true, null));
            var dispatcher = new SyncDispatchService(database, transport);

            var result = await dispatcher.DispatchDueAsync(DateTime.UtcNow.AddMinutes(1));

            Assert.Equal(0, result.Acknowledged);
            Assert.Equal(1, result.Deferred);
            var item = Assert.Single(database.GetSyncOutbox());
            Assert.Equal("Pending", item.Status);
            Assert.Equal(1, item.Attempts);
        }
        finally
        {
            SqliteConnection.ClearAllPools();
            foreach (var suffix in new[] { "", "-shm", "-wal" })
                if (File.Exists(path + suffix)) File.Delete(path + suffix);
        }
    }

    private static string? ReadLocalEnvValue(string key)
    {
        var environmentValue = Environment.GetEnvironmentVariable(key);
        if (!string.IsNullOrWhiteSpace(environmentValue)) return environmentValue;

        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        for (var level = 0; level < 8 && directory is not null; level++, directory = directory.Parent)
        {
            var envPath = Path.Combine(directory.FullName, ".env");
            if (!File.Exists(envPath)) continue;
            foreach (var line in File.ReadAllLines(envPath))
            {
                var separator = line.IndexOf('=');
                if (separator > 0 && line[..separator].Trim().Equals(key, StringComparison.Ordinal))
                    return line[(separator + 1)..].Trim().Trim('"');
            }
        }
        return null;
    }

    private sealed class FakeSyncTransport(SyncAcknowledgement acknowledgement) : ISyncTransport
    {
        public Task<SyncAcknowledgement> SendAsync(SyncEnvelope envelope, CancellationToken cancellationToken = default) => Task.FromResult(acknowledgement);
    }
}