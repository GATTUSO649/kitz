using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace MatrixConnector.Core;

public sealed class NetworkDiscovery
{
    public async Task<IReadOnlyList<RouterCandidate>> ScanAsync(CancellationToken cancellationToken = default)
    {
        var hosts = new HashSet<IPAddress>();
        foreach (var adapter in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (adapter.OperationalStatus != OperationalStatus.Up) continue;
            foreach (var address in adapter.GetIPProperties().UnicastAddresses)
            {
                if (address.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                var gateway = adapter.GetIPProperties().GatewayAddresses.FirstOrDefault(g => g.Address.AddressFamily == AddressFamily.InterNetwork)?.Address;
                if (gateway is not null) hosts.Add(gateway);

                var mask = address.IPv4Mask;
                if (mask is null) continue;
                var ip = address.Address.GetAddressBytes();
                var netmask = mask.GetAddressBytes();
                var network = ip.Select((b, i) => (byte)(b & netmask[i])).ToArray();
                var hostCount = (~BitConverter.ToUInt32(netmask, 0)) & 0xffffffff;
                if (hostCount > 254) continue;
                for (uint i = 1; i < hostCount; i++)
                {
                    if (cancellationToken.IsCancellationRequested) break;
                    var addressBytes = (uint)((network[0] << 24) | (network[1] << 16) | (network[2] << 8) | network[3]);
                    var candidate = new[] { (byte)((addressBytes + i) >> 24), (byte)((addressBytes + i) >> 16), (byte)((addressBytes + i) >> 8), (byte)(addressBytes + i) };
                    hosts.Add(new IPAddress(candidate));
                }
            }
        }

        var results = new List<RouterCandidate>();
        var tasks = hosts.Take(254).Select(async host =>
        {
            var reachable = new List<int>();
            foreach (var port in new[] { 8728, 8729, 443 })
            {
                if (await PortIsReachableAsync(host, port, 400, cancellationToken)) reachable.Add(port);
            }
            if (reachable.Count > 0) results.Add(new RouterCandidate
            {
                Host = host.ToString(),
                Ports = reachable.ToArray(),
                RestAvailable = reachable.Contains(443),
                ApiAvailable = reachable.Contains(8728),
            });
        });
        await Task.WhenAll(tasks);
        return results.OrderBy(r => r.Host, StringComparer.Ordinal).ToList();
    }

    private static async Task<bool> PortIsReachableAsync(IPAddress host, int port, int timeoutMs, CancellationToken cancellationToken)
    {
        try
        {
            using var socket = new Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp);
            using var registration = cancellationToken.Register(socket.Dispose);
            var connect = socket.ConnectAsync(host, port);
            var completed = await Task.WhenAny(connect, Task.Delay(timeoutMs, cancellationToken));
            return completed == connect && socket.Connected;
        }
        catch
        {
            return false;
        }
    }
}
