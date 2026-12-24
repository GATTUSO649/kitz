using MATRIX.Desktop.Services;

namespace MATRIX.Network.Tests;

public sealed class RouterConfigurationTests
{
    [Fact]
    public async Task SetInterfaceEnabled_SavesBackupBeforeMutation()
    {
        var calls = new List<string>();
        var client = new FakeClient(calls);
        var backup = new FakeBackupStore(calls);
        var service = new RouterConfigurationService(client, backup, "192.168.88.1");

        var result = await service.SetInterfaceEnabledAsync("*3", false);

        Assert.Equal(new[] { "export", "backup", "disable" }, calls);
        Assert.Equal("backup-token", result.ProtectedBackupPath);
        Assert.Equal("true", result.Interface.Disabled);
    }

    [Fact]
    public async Task RenameInterface_AbortsWhenBackupCannotBeSaved()
    {
        var calls = new List<string>();
        var service = new RouterConfigurationService(new FakeClient(calls), new FakeBackupStore(calls) { ThrowOnSave = true }, "192.168.88.1");

        await Assert.ThrowsAsync<IOException>(() => service.RenameInterfaceAsync("*3", "uplink"));

        Assert.Equal(new[] { "export", "backup" }, calls);
    }

    [Fact]
    public async Task InterfaceMutation_AbortsWhenExportIsEmpty()
    {
        var calls = new List<string>();
        var service = new RouterConfigurationService(new FakeClient(calls) { Export = " " }, new FakeBackupStore(calls), "192.168.88.1");

        await Assert.ThrowsAsync<InvalidDataException>(() => service.SetInterfaceEnabledAsync("*3", true));

        Assert.Equal(new[] { "export" }, calls);
    }

    [Fact]
    public void HotspotCommandsAreTypedAndValidateRouterSuppliedValues()
    {
        Assert.Equal(new[] { "/ip/hotspot/user/add", "=name=guest-1", "=password=strong-password", "=profile=default", "=comment=front desk" },
            RouterOsCommands.AddHotspotUser("guest-1", "strong-password", "default", "front desk"));
        Assert.Equal(new[] { "/ip/hotspot/user/disable", "=.id=*A" }, RouterOsCommands.SetHotspotUserEnabled("*A", false));
        Assert.Equal(new[] { "/ip/hotspot/active/remove", "=.id=*B" }, RouterOsCommands.RemoveHotspotSession("*B"));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.AddHotspotUser("guest\n1", "password", "default", ""));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.AddHotspotUser("guest", "", "default", ""));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.RemoveHotspotSession("*A\n"));
    }

    [Fact]
    public void BridgeVlanWirelessAndQueueTreeCommandsUseFixedPaths()
    {
        Assert.Equal(new[] { "/interface/bridge/add", "=name=bridge-lan", "=vlan-filtering=true", "=comment=LAN bridge" },
            RouterOsCommands.AddBridge("bridge-lan", true, "LAN bridge"));
        Assert.Equal(new[] { "/interface/bridge/port/add", "=bridge=bridge-lan", "=interface=ether2", "=pvid=20" },
            RouterOsCommands.AddBridgePort("bridge-lan", "ether2", "20", false));
        Assert.Equal(new[] { "/interface/bridge/vlan/add", "=bridge=bridge-lan", "=vlan-ids=20", "=tagged=bridge-lan,ether1", "=untagged=ether2", "=comment=Staff" },
            RouterOsCommands.AddBridgeVlan("bridge-lan", 20, "bridge-lan,ether1", "ether2", "Staff"));
        Assert.Equal(new[] { "/interface/vlan/add", "=name=vlan20", "=interface=ether1", "=vlan-id=20", "=comment=Staff VLAN" },
            RouterOsCommands.AddVlanInterface("vlan20", "ether1", 20, "Staff VLAN"));
        Assert.Equal(new[] { "/interface/wireless/set", "=.id=*5", "=disabled=yes" },
            RouterOsCommands.SetWirelessInterfaceDisabled("*5", true));
        Assert.Equal(new[] { "/queue/tree/add", "=name=download-20", "=parent=global", "=max-limit=20M", "=priority=4", "=packet-mark=download20", "=comment=Staff download" },
            RouterOsCommands.AddQueueTree("download-20", "global", "download20", "20M", 4, "Staff download"));
        Assert.Throws<ArgumentOutOfRangeException>(() => RouterOsCommands.AddBridgeVlan("bridge-lan", 4095, "", "", ""));
        Assert.Throws<ArgumentOutOfRangeException>(() => RouterOsCommands.AddQueueTree("q", "global", "", "20M", 9, ""));
    }

    [Fact]
    public void HotspotProfileAndQueueCommandsValidateAndUseFixedPaths()
    {
        Assert.Equal(new[] { "/ip/hotspot/user/profile/add", "=name=hourly", "=address-pool=hotspot", "=session-timeout=3600s", "=idle-timeout=300s", "=shared-users=1", "=rate-limit=5000k/5000k" },
            RouterOsCommands.AddHotspotProfile("hourly", "hotspot", 3600, 300, 1, 5000));
        Assert.Equal(new[] { "/queue/simple/add", "=name=customer-1", "=target=192.168.88.10/32", "=max-limit=5000k/2000k", "=disabled=no" },
            RouterOsCommands.AddSimpleQueue("customer-1", "192.168.88.10/32", 2000, 5000, false));
        Assert.Equal(new[] { "/queue/simple/disable", "=.id=*12" }, RouterOsCommands.SetSimpleQueueEnabled("*12", false));
        Assert.Equal(new[] { "/queue/simple/remove", "=.id=*12" }, RouterOsCommands.RemoveSimpleQueue("*12"));
        Assert.Throws<ArgumentOutOfRangeException>(() => RouterOsCommands.AddHotspotProfile("hourly", "hotspot", -1, 300, 1, 5000));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.AddSimpleQueue("bad\nqueue", "192.168.88.10/32", 2000, 5000, false));
    }

    [Fact]
    public void BinaryBackupAndRestoreCommandsAreValidated()
    {
        Assert.Equal(new[] { "/system/backup/save", "=name=chr-baseline" }, RouterOsCommands.CreateBinaryBackup("chr-baseline"));
        Assert.Equal(new[] { "/system/backup/load", "=name=chr-baseline" }, RouterOsCommands.LoadBinaryBackup("chr-baseline"));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.CreateBinaryBackup("bad/name"));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.LoadBinaryBackup("bad:backup"));
    }

    [Fact]
    public void HotspotUserRemovalAndRouterRebootUseFixedCommands()
    {
        Assert.Equal(new[] { "/ip/hotspot/user/remove", "=.id=*20" }, RouterOsCommands.RemoveHotspotUser("*20"));
        Assert.Equal(new[] { "/system/reboot" }, RouterOsCommands.RebootRouter());
        Assert.Throws<ArgumentException>(() => RouterOsCommands.RemoveHotspotUser("*20\n/system/reboot"));
    }

    [Fact]
    public void IpRoutingFirewallAndNatCommandsUseFixedRouterOsPaths()
    {
        Assert.Equal(new[] { "/ip/dhcp-server/network/add", "=address=192.168.88.0/24", "=gateway=192.168.88.1", "=dns-server=1.1.1.1,8.8.8.8", "=comment=LAN" },
            RouterOsCommands.AddDhcpNetwork("192.168.88.0/24", "192.168.88.1", "dhcp1", "1.1.1.1,8.8.8.8", "LAN"));
        Assert.Equal(new[] { "/ip/address/add", "=address=192.168.88.1/24", "=interface=bridge", "=comment=LAN gateway" },
            RouterOsCommands.AddIpAddress("192.168.88.1/24", "bridge", "LAN gateway"));
        Assert.Equal(new[] { "/ip/route/add", "=dst-address=10.0.0.0/8", "=gateway=192.168.88.254", "=routing-table=main", "=distance=10", "=comment=Branch" },
            RouterOsCommands.AddStaticRoute("10.0.0.0/8", "192.168.88.254", "main", 10, "Branch"));
        Assert.Equal(new[] { "/ip/firewall/filter/add", "=chain=input", "=action=drop", "=protocol=icmp", "=comment=No ping", "=disabled=no" },
            RouterOsCommands.AddFirewallRule("input", "drop", "", "", "icmp", "No ping", false));
        Assert.Equal(new[] { "/ip/firewall/nat/add", "=chain=srcnat", "=action=masquerade", "=out-interface=ether1", "=comment=Internet" },
            RouterOsCommands.AddMasqueradeRule("ether1", "", "Internet"));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.AddFirewallRule("invalid", "drop", "", "", "", "", false));
        Assert.Throws<ArgumentOutOfRangeException>(() => RouterOsCommands.AddStaticRoute("10.0.0.0/8", "192.168.88.254", "main", 0, ""));
    }

    [Fact]
    public void DhcpStaticLeaseCommandsValidateMacAndAddress()
    {
        Assert.Equal(new[] { "/ip/dhcp-server/lease/add", "=mac-address=00:11:22:33:44:55", "=address=192.168.88.10", "=server=dhcp1", "=comment=printer" },
            RouterOsCommands.AddDhcpStaticLease("00:11:22:33:44:55", System.Net.IPAddress.Parse("192.168.88.10"), "dhcp1", "printer"));
        Assert.Equal(new[] { "/ip/dhcp-server/lease/remove", "=.id=*5" }, RouterOsCommands.RemoveDhcpStaticLease("*5"));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.AddDhcpStaticLease("bad-mac", System.Net.IPAddress.Parse("192.168.88.10"), "dhcp1", ""));
        Assert.Throws<ArgumentException>(() => RouterOsCommands.AddDhcpStaticLease("00:11:22:33:44:55", System.Net.IPAddress.Parse("224.0.0.1"), "dhcp1", ""));
    }

    private sealed class FakeClient(List<string> calls) : IRouterInterfaceConfigurationClient
    {
        public string Export { get; init; } = "/interface print";
        public Task<string> ExportConfigurationAsync(CancellationToken cancellationToken = default)
        {
            calls.Add("export");
            return Task.FromResult(Export);
        }

        public Task<RouterInterface> SetInterfaceEnabledAsync(string routerItemId, bool enabled, CancellationToken cancellationToken = default)
        {
            calls.Add(enabled ? "enable" : "disable");
            return Task.FromResult(new RouterInterface(routerItemId, "ether1", "ether", "false", enabled ? "false" : "true"));
        }

        public Task<RouterInterface> RenameInterfaceAsync(string routerItemId, string newName, CancellationToken cancellationToken = default)
        {
            calls.Add("rename");
            return Task.FromResult(new RouterInterface(routerItemId, newName, "ether", "true", "false"));
        }
    }

    private sealed class FakeBackupStore(List<string> calls) : IRouterBackupStore
    {
        public bool ThrowOnSave { get; init; }
        public Task<string> SaveProtectedExportAsync(string routerAddress, string export, CancellationToken cancellationToken = default)
        {
            calls.Add("backup");
            if (ThrowOnSave) throw new IOException("backup storage unavailable");
            return Task.FromResult("backup-token");
        }
    }
}