using System.Net;
using System.Net.Sockets;

namespace MATRIX.Desktop.Services;

public static class RouterOsCommands
{
    public static string[] SetInterfaceEnabled(string routerItemId, bool enabled)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { enabled ? "/interface/enable" : "/interface/disable", $"=.id={routerItemId}" };
    }

    public static string[] RenameInterface(string routerItemId, string newName)
    {
        ValidateRouterItemId(routerItemId);
        if (string.IsNullOrWhiteSpace(newName) || newName.Length > 64 || newName.Any(char.IsControl))
            throw new ArgumentException("Interface name must contain 1 to 64 non-control characters.", nameof(newName));
        return new[] { "/interface/set", $"=.id={routerItemId}", $"=name={newName}" };
    }

    public static string[] SetDnsServers(IEnumerable<IPAddress> servers)
    {
        var addresses = servers?.Distinct().ToArray() ?? throw new ArgumentNullException(nameof(servers));
        if (addresses.Length is < 1 or > 4)
            throw new ArgumentException("Configure between one and four DNS server IP addresses.", nameof(servers));
        if (addresses.Any(address => address.Equals(IPAddress.Any) || address.Equals(IPAddress.IPv6Any)))
            throw new ArgumentException("Unspecified addresses are not valid DNS servers.", nameof(servers));
        return new[] { "/ip/dns/set", $"=servers={string.Join(',', addresses.Select(address => address.ToString()))}" };
    }

    public static string[] AddHotspotUser(string username, string password, string profile, string comment)
    {
        ValidateText(username, nameof(username), 64, required: true);
        ValidateText(password, nameof(password), 128, required: true);
        ValidateText(profile, nameof(profile), 64, required: false);
        ValidateText(comment, nameof(comment), 200, required: false);
        var words = new List<string> { "/ip/hotspot/user/add", $"=name={username}", $"=password={password}" };
        if (!string.IsNullOrWhiteSpace(profile)) words.Add($"=profile={profile}");
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] SetHotspotUserEnabled(string routerItemId, bool enabled)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { enabled ? "/ip/hotspot/user/enable" : "/ip/hotspot/user/disable", $"=.id={routerItemId}" };
    }

    public static string[] AddHotspotProfile(string name, string addressPool, int sessionTimeoutSeconds, int idleTimeoutSeconds, int sharedUsers, int rateLimitKbps)
    {
        ValidateText(name, nameof(name), 64, required: true);
        ValidateText(addressPool, nameof(addressPool), 64, required: false);
        if (sessionTimeoutSeconds is < 0 or > 31_536_000) throw new ArgumentOutOfRangeException(nameof(sessionTimeoutSeconds));
        if (idleTimeoutSeconds is < 0 or > 31_536_000) throw new ArgumentOutOfRangeException(nameof(idleTimeoutSeconds));
        if (sharedUsers is < 1 or > 1000) throw new ArgumentOutOfRangeException(nameof(sharedUsers));
        if (rateLimitKbps is < 0 or > 10_000_000) throw new ArgumentOutOfRangeException(nameof(rateLimitKbps));
        var words = new List<string> { "/ip/hotspot/user/profile/add", $"=name={name}" };
        if (!string.IsNullOrWhiteSpace(addressPool)) words.Add($"=address-pool={addressPool}");
        if (sessionTimeoutSeconds > 0) words.Add($"=session-timeout={sessionTimeoutSeconds}s");
        if (idleTimeoutSeconds > 0) words.Add($"=idle-timeout={idleTimeoutSeconds}s");
        words.Add($"=shared-users={sharedUsers}");
        if (rateLimitKbps > 0) words.Add($"=rate-limit={rateLimitKbps}k/{rateLimitKbps}k");
        return words.ToArray();
    }

    public static string[] AddDhcpNetwork(string address, string gateway, string dhcpServer, string dnsServers, string comment)
    {
        var cidrParts = address.Split('/', 2, StringSplitOptions.TrimEntries);
        if (!IPAddress.TryParse(cidrParts[0], out var subnet) || subnet.AddressFamily != AddressFamily.InterNetwork)
            throw new ArgumentException("DHCP network address must be valid IPv4 CIDR or address.", nameof(address));
        if (cidrParts.Length == 2 && (!int.TryParse(cidrParts[1], out var prefix) || prefix is < 0 or > 32))
            throw new ArgumentException("DHCP network CIDR prefix is invalid.", nameof(address));
        ValidateText(gateway, nameof(gateway), 64, required: true);
        ValidateText(dhcpServer, nameof(dhcpServer), 64, required: true);
        ValidateText(dnsServers, nameof(dnsServers), 128, required: false);
        ValidateText(comment, nameof(comment), 200, required: false);
        var words = new List<string> { "/ip/dhcp-server/network/add", $"=address={address}", $"=gateway={gateway}" };
        if (!string.IsNullOrWhiteSpace(dnsServers)) words.Add($"=dns-server={dnsServers}");
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] AddIpAddress(string address, string interfaceName, string comment)
    {
        ValidateText(address, nameof(address), 64, required: true);
        ValidateText(interfaceName, nameof(interfaceName), 64, required: true);
        ValidateText(comment, nameof(comment), 200, required: false);
        var words = new List<string> { "/ip/address/add", $"=address={address}", $"=interface={interfaceName}" };
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] RemoveRouterItem(string path, string routerItemId)
    {
        if (path is not ("/ip/address/remove" or "/ip/route/remove" or "/ip/firewall/filter/remove" or "/ip/firewall/nat/remove" or "/queue/tree/remove"))
            throw new ArgumentException("Unsupported RouterOS removal path.", nameof(path));
        ValidateRouterItemId(routerItemId);
        return new[] { path, $"=.id={routerItemId}" };
    }

    public static string[] AddStaticRoute(string dstAddress, string gateway, string routingTable, int distance, string comment)
    {
        ValidateText(dstAddress, nameof(dstAddress), 64, required: true);
        ValidateText(gateway, nameof(gateway), 64, required: true);
        ValidateText(routingTable, nameof(routingTable), 64, required: false);
        ValidateText(comment, nameof(comment), 200, required: false);
        var words = new List<string> { "/ip/route/add", $"=dst-address={dstAddress}", $"=gateway={gateway}" };
        if (!string.IsNullOrWhiteSpace(routingTable)) words.Add($"=routing-table={routingTable}");
        if (distance is < 1 or > 255) throw new ArgumentOutOfRangeException(nameof(distance));
        words.Add($"=distance={distance}");
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] AddFirewallRule(string chain, string action, string srcAddress, string dstAddress, string protocol, string comment, bool disabled)
    {
        if (chain is not ("input" or "forward" or "output")) throw new ArgumentException("Unsupported filter chain.", nameof(chain));
        if (action is not ("accept" or "drop" or "reject" or "log")) throw new ArgumentException("Unsupported filter action.", nameof(action));
        ValidateText(srcAddress, nameof(srcAddress), 128, required: false);
        ValidateText(dstAddress, nameof(dstAddress), 128, required: false);
        ValidateText(protocol, nameof(protocol), 32, required: false);
        ValidateText(comment, nameof(comment), 200, required: false);
        var words = new List<string> { "/ip/firewall/filter/add", $"=chain={chain}", $"=action={action}" };
        if (!string.IsNullOrWhiteSpace(srcAddress)) words.Add($"=src-address={srcAddress}");
        if (!string.IsNullOrWhiteSpace(dstAddress)) words.Add($"=dst-address={dstAddress}");
        if (!string.IsNullOrWhiteSpace(protocol)) words.Add($"=protocol={protocol}");
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        words.Add(disabled ? "=disabled=yes" : "=disabled=no");
        return words.ToArray();
    }

    public static string[] AddMasqueradeRule(string outInterface, string srcAddress, string comment)
    {
        ValidateText(outInterface, nameof(outInterface), 64, required: true);
        ValidateText(srcAddress, nameof(srcAddress), 128, required: false);
        ValidateText(comment, nameof(comment), 200, required: false);
        var words = new List<string> { "/ip/firewall/nat/add", "=chain=srcnat", "=action=masquerade", $"=out-interface={outInterface}" };
        if (!string.IsNullOrWhiteSpace(srcAddress)) words.Add($"=src-address={srcAddress}");
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] AddBridge(string name, bool vlanFiltering, string comment)
    {
        ValidateText(name, nameof(name), 64, required: true);
        ValidateText(comment, nameof(comment), 200, required: false);
        var words = new List<string> { "/interface/bridge/add", $"=name={name}", $"=vlan-filtering={vlanFiltering.ToString().ToLowerInvariant()}" };
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] AddBridgePort(string bridge, string interfaceName, string pvid, bool tagged)
    {
        ValidateText(bridge, nameof(bridge), 64, required: true);
        ValidateText(interfaceName, nameof(interfaceName), 64, required: true);
        if (!int.TryParse(pvid, out var vlanId) || vlanId is < 1 or > 4094)
            throw new ArgumentException("Bridge PVID must be from 1 to 4094.", nameof(pvid));
        return new[] { "/interface/bridge/port/add", $"=bridge={bridge}", $"=interface={interfaceName}", $"=pvid={vlanId}" };
    }

    public static string[] AddBridgeVlan(string bridge, int vlanId, string taggedPorts, string untaggedPorts, string comment)
    {
        ValidateText(bridge, nameof(bridge), 64, required: true);
        if (vlanId is < 1 or > 4094) throw new ArgumentOutOfRangeException(nameof(vlanId));
        ValidateText(taggedPorts, nameof(taggedPorts), 512, required: false);
        ValidateText(untaggedPorts, nameof(untaggedPorts), 512, required: false);
        ValidateText(comment, nameof(comment), 200, required: false);
        var words = new List<string> { "/interface/bridge/vlan/add", $"=bridge={bridge}", $"=vlan-ids={vlanId}" };
        if (!string.IsNullOrWhiteSpace(taggedPorts)) words.Add($"=tagged={taggedPorts}");
        if (!string.IsNullOrWhiteSpace(untaggedPorts)) words.Add($"=untagged={untaggedPorts}");
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] AddVlanInterface(string name, string interfaceName, int vlanId, string comment)
    {
        ValidateText(name, nameof(name), 64, required: true);
        ValidateText(interfaceName, nameof(interfaceName), 64, required: true);
        ValidateText(comment, nameof(comment), 200, required: false);
        if (vlanId is < 1 or > 4094) throw new ArgumentOutOfRangeException(nameof(vlanId));
        var words = new List<string> { "/interface/vlan/add", $"=name={name}", $"=interface={interfaceName}", $"=vlan-id={vlanId}" };
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] SetWirelessInterfaceDisabled(string routerItemId, bool disabled)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { "/interface/wireless/set", $"=.id={routerItemId}", disabled ? "=disabled=yes" : "=disabled=no" };
    }

    public static string[] AddQueueTree(string name, string parent, string packetMark, string maxLimit, int priority, string comment)
    {
        ValidateText(name, nameof(name), 64, required: true);
        ValidateText(parent, nameof(parent), 64, required: true);
        ValidateText(packetMark, nameof(packetMark), 64, required: false);
        ValidateText(maxLimit, nameof(maxLimit), 64, required: true);
        ValidateText(comment, nameof(comment), 200, required: false);
        if (priority is < 1 or > 8) throw new ArgumentOutOfRangeException(nameof(priority));
        var words = new List<string> { "/queue/tree/add", $"=name={name}", $"=parent={parent}", $"=max-limit={maxLimit}", $"=priority={priority}" };
        if (!string.IsNullOrWhiteSpace(packetMark)) words.Add($"=packet-mark={packetMark}");
        if (!string.IsNullOrWhiteSpace(comment)) words.Add($"=comment={comment}");
        return words.ToArray();
    }

    public static string[] RemoveHotspotProfile(string routerItemId)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { "/ip/hotspot/user/profile/remove", $"=.id={routerItemId}" }; 
    }

    public static string[] AddSimpleQueue(string name, string target, int maxUploadKbps, int maxDownloadKbps, bool disabled)
    {
        ValidateText(name, nameof(name), 64, required: true);
        ValidateText(target, nameof(target), 128, required: true);
        if (maxUploadKbps is < 0 or > 10_000_000 || maxDownloadKbps is < 0 or > 10_000_000)
            throw new ArgumentOutOfRangeException("Queue limits must be between 0 and 10 Gbps.");
        var rx = maxDownloadKbps == 0 ? "0" : $"{maxDownloadKbps}k";
        var tx = maxUploadKbps == 0 ? "0" : $"{maxUploadKbps}k";
        return new[] { "/queue/simple/add", $"=name={name}", $"=target={target}", $"=max-limit={rx}/{tx}", disabled ? "=disabled=yes" : "=disabled=no" };
    }

    public static string[] SetSimpleQueueEnabled(string routerItemId, bool enabled)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { enabled ? "/queue/simple/enable" : "/queue/simple/disable", $"=.id={routerItemId}" };
    }

    public static string[] RemoveSimpleQueue(string routerItemId)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { "/queue/simple/remove", $"=.id={routerItemId}" };
    }

    public static string[] RemoveHotspotUser(string routerItemId)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { "/ip/hotspot/user/remove", $"=.id={routerItemId}" };
    }

    public static string[] CreateBinaryBackup(string name)
    {
        ValidateText(name, nameof(name), 64, required: true);
        if (name.Any(character => character is '/' or '\\' or ':' or '*' or '?' or '"' or '<' or '>' or '|'))
            throw new ArgumentException("RouterOS backup name contains an unsupported character.", nameof(name));
        return new[] { "/system/backup/save", $"=name={name}" };
    }

    public static string[] LoadBinaryBackup(string name)
    {
        ValidateText(name, nameof(name), 64, required: true);
        if (name.Any(character => character is '/' or '\\' or ':' or '*' or '?' or '"' or '<' or '>' or '|'))
            throw new ArgumentException("RouterOS backup name contains an unsupported character.", nameof(name));
        return new[] { "/system/backup/load", $"=name={name}" };
    }

    public static string[] AddSelfSignedCertificate(string name, string commonName, string ipAddress, int daysValid)
    {
        ValidateText(name, nameof(name), 64, required: true);
        ValidateText(commonName, nameof(commonName), 128, required: true);
        if (!IPAddress.TryParse(ipAddress, out var address) || address.AddressFamily != AddressFamily.InterNetwork)
            throw new ArgumentException("Certificate IP SAN must be a valid IPv4 address.", nameof(ipAddress));
        if (daysValid is < 1 or > 3650) throw new ArgumentOutOfRangeException(nameof(daysValid));
        return new[]
        {
            "/certificate/add",
            $"=name={name}",
            $"=common-name={commonName}",
            $"=subject-alt-name=IP:{address}",
            "=key-usage=tls-server",
            "=key-size=2048",
            $"=days-valid={daysValid}"
        };
    }

    public static string[] SignCertificate(string name)
    {
        ValidateText(name, nameof(name), 64, required: true);
        return new[] { "/certificate/sign", $"=name={name}" };
    }

    public static string[] SetApiSslService(string routerItemId, string certificateName, string allowedAddress, bool disabled)
    {
        ValidateRouterItemId(routerItemId);
        ValidateText(certificateName, nameof(certificateName), 64, required: true);
        ValidateText(allowedAddress, nameof(allowedAddress), 128, required: true);
        return new[]
        {
            "/ip/service/set",
            $"=.id={routerItemId}",
            $"=certificate={certificateName}",
            $"=allowed-address={allowedAddress}",
            disabled ? "=disabled=yes" : "=disabled=no"
        };
    }

    public static string[] RebootRouter()
    {
        return new[] { "/system/reboot" };
    }

    public static string[] RemoveHotspotSession(string routerItemId)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { "/ip/hotspot/active/remove", $"=.id={routerItemId}" };
    }

    public static string[] AddDhcpStaticLease(string macAddress, IPAddress address, string serverName, string comment)
    {
        var octets = macAddress.Split(':');
        if (octets.Length != 6 || octets.Any(octet => octet.Length != 2 || !byte.TryParse(octet, System.Globalization.NumberStyles.HexNumber, System.Globalization.CultureInfo.InvariantCulture, out _)))
            throw new ArgumentException("Enter a MAC address in aa:bb:cc:dd:ee:ff format.", nameof(macAddress));
        if (address.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork || address.Equals(IPAddress.Any) || address.GetAddressBytes()[0] >= 224)
            throw new ArgumentException("Enter a valid unicast IPv4 address for the lease.", nameof(address));
        ValidateText(serverName, nameof(serverName), 64, required: true);
        ValidateText(comment, nameof(comment), 200, required: false);
        return new[] { "/ip/dhcp-server/lease/add", $"=mac-address={macAddress.ToUpperInvariant()}", $"=address={address}", $"=server={serverName}", $"=comment={comment}" };
    }

    public static string[] RemoveDhcpStaticLease(string routerItemId)
    {
        ValidateRouterItemId(routerItemId);
        return new[] { "/ip/dhcp-server/lease/remove", $"=.id={routerItemId}" };
    }

    private static void ValidateText(string value, string parameterName, int maximumLength, bool required)
    {
        if (value is null || value.Any(char.IsControl) || value.Length > maximumLength || (required && string.IsNullOrWhiteSpace(value)))
            throw new ArgumentException($"Value must be {(required ? "non-empty and " : "")}{maximumLength} characters or fewer without control characters.", parameterName);
    }

    private static void ValidateRouterItemId(string routerItemId)
    {
        if (string.IsNullOrWhiteSpace(routerItemId) || routerItemId.Length > 64 || routerItemId.Any(char.IsControl))
            throw new ArgumentException("RouterOS item ID is invalid.", nameof(routerItemId));
    }
}