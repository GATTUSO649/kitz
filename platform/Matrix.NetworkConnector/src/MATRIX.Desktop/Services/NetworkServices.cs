using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Net.Http;
using System.Net.Security;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Security.Cryptography.X509Certificates;

namespace MATRIX.Desktop.Services;

public sealed record LocalInterface(string Name, string Description, string Type, string Status, string Address, string Gateway, string DhcpServers, string Speed, long ReceivedBytes, long SentBytes, string Ipv6Addresses = "", string Gateways = "");
public sealed record DiscoveredHost(string Address, string Hostname, string MacAddress, long? LatencyMs, string Status, string Manufacturer = "Unknown", string DeviceType = "Unknown", string IdentificationConfidence = "Observed only");
public sealed record WifiAccessPoint(string Ssid, string Bssid, string Authentication, int? Channel, int? SignalPercent, string Band, string RadioType);
public sealed record Ipv4Subnet(string Network, int PrefixLength, string Netmask, string? FirstHost, string? LastHost, string Broadcast, ulong UsableHostCount);
public sealed record DnsPerformanceResult(int Requested, int Successful, double? AverageMilliseconds, IReadOnlyList<string> Addresses, string? Error);
public sealed record TlsCertificateDetails(string Host, string Subject, string Issuer, DateTime NotBefore, DateTime NotAfter, string Protocol, bool IsExpired);
public sealed record MtuProbeResult(int MaximumPayloadBytes, int EstimatedPathMtuBytes, string Target);
public sealed record TcpConnectionInfo(string LocalEndpoint, string RemoteEndpoint, string State);
public sealed record TcpPortScanResult(int Port, string Service, string State, long? ResponseTimeMs);

public static class Ipv4SubnetCalculator
{
    public static Ipv4Subnet Calculate(IPAddress address, int prefixLength)
    {
        if (address.AddressFamily != AddressFamily.InterNetwork)
            throw new ArgumentException("Only IPv4 addresses are supported.", nameof(address));
        if (prefixLength is < 0 or > 32)
            throw new ArgumentOutOfRangeException(nameof(prefixLength));

        var value = BitConverter.ToUInt32(address.GetAddressBytes().Reverse().ToArray());
        var mask = prefixLength == 0 ? 0u : uint.MaxValue << (32 - prefixLength);
        var network = value & mask;
        var broadcast = network | ~mask;
        var hasHostAddresses = prefixLength < 31;
        var count = hasHostAddresses ? (1UL << (32 - prefixLength)) - 2 : 0;
        static string Format(uint number) => new IPAddress(BitConverter.GetBytes(number).Reverse().ToArray()).ToString();
        return new Ipv4Subnet(Format(network), prefixLength, Format(mask), hasHostAddresses ? Format(network + 1) : null, hasHostAddresses ? Format(broadcast - 1) : null, Format(broadcast), count);
    }
}

public static class NetworkServices
{
    public static IReadOnlyList<TcpConnectionInfo> GetActiveTcpConnections() => IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpConnections()
        .Select(connection => new TcpConnectionInfo(connection.LocalEndPoint.ToString(), connection.RemoteEndPoint.ToString(), connection.State.ToString()))
        .OrderBy(connection => connection.LocalEndpoint, StringComparer.Ordinal)
        .ThenBy(connection => connection.RemoteEndpoint, StringComparer.Ordinal)
        .ToArray();

    public static IReadOnlyList<IPAddress> BuildPrivateAddressRange(string startAddress, string endAddress)
    {
        if (!IPAddress.TryParse(startAddress, out var start) || start.AddressFamily != AddressFamily.InterNetwork ||
            !IPAddress.TryParse(endAddress, out var end) || end.AddressFamily != AddressFamily.InterNetwork)
            throw new ArgumentException("Enter valid IPv4 start and end addresses.");
        if (!IsPrivateIpv4(start) || !IsPrivateIpv4(end))
            throw new ArgumentException("Configured scans are limited to private IPv4 address ranges.");

        var firstBytes = start.GetAddressBytes();
        var lastBytes = end.GetAddressBytes();
        if (!firstBytes.Take(3).SequenceEqual(lastBytes.Take(3)))
            throw new ArgumentException("Configured range must stay within one /24 subnet.");
        var first = ToUInt32(firstBytes);
        var last = ToUInt32(lastBytes);
        if (last < first || last - first + 1 > 254)
            throw new ArgumentException("Configured range must contain between 1 and 254 addresses in ascending order.");
        return Enumerable.Range(0, checked((int)(last - first + 1))).Select(offset => FromUInt32(first + (uint)offset)).ToArray();
    }

    public static IReadOnlyList<IPAddress> BuildPrivateCidrRange(string cidr)
    {
        var parts = (cidr ?? "").Split('/', StringSplitOptions.TrimEntries);
        if (parts.Length != 2 || !IPAddress.TryParse(parts[0], out var address) || address.AddressFamily != AddressFamily.InterNetwork ||
            !int.TryParse(parts[1], out var prefixLength) || prefixLength is < 0 or > 32)
            throw new ArgumentException("Enter a valid IPv4 CIDR range, such as 192.168.6.0/24.", nameof(cidr));
        if (!IsPrivateIpv4(address))
            throw new ArgumentException("Configured scans are limited to private IPv4 address ranges.", nameof(cidr));

        var value = ToUInt32(address.GetAddressBytes());
        var mask = prefixLength == 0 ? 0u : uint.MaxValue << (32 - prefixLength);
        var network = value & mask;
        var broadcast = network | ~mask;
        var first = prefixLength < 31 ? network + 1 : network;
        var last = prefixLength < 31 ? broadcast - 1 : broadcast;
        var count = (long)last - first + 1;
        if (count is < 1 or > 254)
            throw new ArgumentException("Configured CIDR range must contain between 1 and 254 usable addresses.", nameof(cidr));
        return Enumerable.Range(0, checked((int)count)).Select(offset => FromUInt32(first + (uint)offset)).ToArray();
    }

    public static IReadOnlyList<LocalInterface> GetInterfaces() => NetworkInterface.GetAllNetworkInterfaces()
        .Where(item => item.NetworkInterfaceType != NetworkInterfaceType.Loopback)
        .Select(item =>
        {
            var properties = item.GetIPProperties();
            var ipv4 = properties.UnicastAddresses.FirstOrDefault(address => address.Address.AddressFamily == AddressFamily.InterNetwork);
            var gateway = properties.GatewayAddresses.FirstOrDefault(address => address.Address.AddressFamily == AddressFamily.InterNetwork)?.Address.ToString() ?? "—";
            var gateways = string.Join(", ", properties.GatewayAddresses.Select(address => address.Address.ToString()).Distinct());
            var ipv6Addresses = string.Join(", ", properties.UnicastAddresses.Where(address => address.Address.AddressFamily == AddressFamily.InterNetworkV6).Select(address => address.Address.ToString()));
            var dhcpServers = string.Join(", ", properties.DhcpServerAddresses.Where(address => address.AddressFamily == AddressFamily.InterNetwork).Select(address => address.ToString()));
            var stats = item.GetIPStatistics();
            return new LocalInterface(item.Name, item.Description, item.NetworkInterfaceType.ToString(), item.OperationalStatus.ToString(), ipv4?.Address.ToString() ?? "—", gateway, string.IsNullOrWhiteSpace(dhcpServers) ? "—" : dhcpServers, item.Speed > 0 ? $"{item.Speed / 1_000_000d:0} Mbps" : "—", stats.BytesReceived, stats.BytesSent, string.IsNullOrWhiteSpace(ipv6Addresses) ? "—" : ipv6Addresses, string.IsNullOrWhiteSpace(gateways) ? "—" : gateways);
        }).ToArray();

    public static async Task<IReadOnlyList<DiscoveredHost>> ScanLocalNetworksAsync(CancellationToken cancellationToken = default, IProgress<string>? progress = null)
    {
        var networks = NetworkInterface.GetAllNetworkInterfaces()
            .Where(item => item.OperationalStatus == OperationalStatus.Up && item.NetworkInterfaceType != NetworkInterfaceType.Loopback)
            .SelectMany(item => item.GetIPProperties().UnicastAddresses
                .Where(address => address.Address.AddressFamily == AddressFamily.InterNetwork && address.IPv4Mask is not null)
                .Select(address => (Address: address.Address, Mask: address.IPv4Mask!)))
            .Where(item => !IPAddress.IsLoopback(item.Address) && !item.Address.ToString().StartsWith("169.254.", StringComparison.Ordinal))
            .GroupBy(item => (item.Address.ToString(), item.Mask.ToString()))
            .Select(group => group.First()).ToArray();

        if (networks.Length == 0)
            return Array.Empty<DiscoveredHost>();

        var candidates = new HashSet<IPAddress>();
        foreach (var network in networks)
        {
            var address = ToUInt32(network.Address.GetAddressBytes());
            var mask = ToUInt32(network.Mask.GetAddressBytes());
            var first = address & mask;
            var last = first | ~mask;
            var hostCount = (long)last - first - 1;
            if (hostCount <= 0)
                continue;
            if (hostCount > 254)
            {
                var boundedStart = address & 0xFFFFFF00;
                first = Math.Max(first, boundedStart);
                last = Math.Min(last, boundedStart + 255);
                progress?.Report($"Large subnet detected; scanning the local /24 slice around {network.Address} (maximum 254 hosts).");
            }
            for (var host = first + 1; host < last; host++)
            {
                var candidate = FromUInt32(host);
                if (!candidate.Equals(network.Address))
                    candidates.Add(candidate);
            }
        }

        return await ProbeHostsAsync(candidates, cancellationToken);
    }

    public static Task<IReadOnlyList<DiscoveredHost>> ScanPrivateRangeAsync(string startAddress, string endAddress, CancellationToken cancellationToken = default)
        => ProbeHostsAsync(BuildPrivateAddressRange(startAddress, endAddress), cancellationToken);

    public static Task<IReadOnlyList<DiscoveredHost>> ScanPrivateCidrAsync(string cidr, CancellationToken cancellationToken = default)
        => ProbeHostsAsync(BuildPrivateCidrRange(cidr), cancellationToken);

    private static async Task<IReadOnlyList<DiscoveredHost>> ProbeHostsAsync(IEnumerable<IPAddress> addresses, CancellationToken cancellationToken)
    {
        var candidates = addresses.ToArray();
        var results = new System.Collections.Concurrent.ConcurrentBag<DiscoveredHost>();
        using var limit = new SemaphoreSlim(24);
        var tasks = candidates.Select(async address =>
        {
            await limit.WaitAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                using var ping = new Ping();
                try
                {
                    var reply = await ping.SendPingAsync(address, 350).ConfigureAwait(false);
                    if (reply.Status == IPStatus.Success)
                    {
                        var macAddress = await Task.Run(() => GetMacAddress(address), cancellationToken).ConfigureAwait(false);
                        var hostname = await ResolveHostNameAsync(address, cancellationToken).ConfigureAwait(false);
                        var manufacturer = IdentifyManufacturer(macAddress);
                        var deviceType = InferDeviceType(hostname, manufacturer);
                        results.Add(new DiscoveredHost(address.ToString(), hostname, macAddress, reply.RoundtripTime, "Online", manufacturer, deviceType, macAddress.Length > 0 ? "Observed MAC and ICMP response" : "Observed ICMP response"));
                        return;
                    }
                }
                catch (PingException) { }
                var mac = await Task.Run(() => GetMacAddress(address), cancellationToken).ConfigureAwait(false);
                if (!string.IsNullOrWhiteSpace(mac))
                {
                    var hostname = await ResolveHostNameAsync(address, cancellationToken).ConfigureAwait(false);
                    var manufacturer = IdentifyManufacturer(mac);
                    var deviceType = InferDeviceType(hostname, manufacturer);
                    results.Add(new DiscoveredHost(address.ToString(), hostname, mac, null, "ARP response", manufacturer, deviceType, "Observed ARP/MAC response"));
                }
            }
            finally { limit.Release(); }
        });
        await Task.WhenAll(tasks).ConfigureAwait(false);
        cancellationToken.ThrowIfCancellationRequested();
        return results.OrderBy(host => ToUInt32(IPAddress.Parse(host.Address).GetAddressBytes())).ToArray();
    }

    public static async Task<(bool Success, long? LatencyMs, string Message)> PingAsync(string host, int timeoutMs = 3000)
    {
        using var ping = new Ping();
        try
        {
            var reply = await ping.SendPingAsync(host, timeoutMs);
            return reply.Status == IPStatus.Success
                ? (true, reply.RoundtripTime, $"Reply from {reply.Address}: time={reply.RoundtripTime} ms, TTL={reply.Options?.Ttl}")
                : (false, null, $"Ping failed: {reply.Status}");
        }
        catch (Exception exception) when (exception is PingException or SocketException or ArgumentException)
        {
            return (false, null, exception.Message);
        }
    }

    public static async Task<IReadOnlyList<IPAddress>> DnsLookupAsync(string host)
    {
        if (IPAddress.TryParse(host, out var address))
            return (await Dns.GetHostEntryAsync(address)).AddressList;
        return await Dns.GetHostAddressesAsync(host);
    }

    public static async Task<IReadOnlyList<string>> TraceRouteAsync(string host, int maxHops = 20, CancellationToken cancellationToken = default)
    {
        var destination = (await Dns.GetHostAddressesAsync(host)).First(address => address.AddressFamily == AddressFamily.InterNetwork);
        var rows = new List<string>();
        using var ping = new Ping();
        for (var ttl = 1; ttl <= maxHops; ttl++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var timer = Stopwatch.StartNew();
            try
            {
                var reply = await ping.SendPingAsync(destination, 900, new byte[32], new PingOptions(ttl, true));
                timer.Stop();
                rows.Add($"{ttl,2}  {reply.Address?.ToString() ?? "*"}  {timer.ElapsedMilliseconds} ms  {reply.Status}");
                if (reply.Status == IPStatus.Success) break;
            }
            catch (PingException) { rows.Add($"{ttl,2}  *  Request timed out"); }
        }
        return rows;
    }

    public static async Task<bool> IsTcpPortOpenAsync(string host, int port, int timeoutMs = 1500)
    {
        using var client = new TcpClient();
        using var timeout = new CancellationTokenSource(timeoutMs);
        try { await client.ConnectAsync(host, port, timeout.Token); return true; }
        catch (Exception exception) when (exception is SocketException or OperationCanceledException) { return false; }
    }

    public static async Task<IReadOnlyList<TcpPortScanResult>> ScanTcpPortsAsync(
        string host,
        int startPort,
        int endPort,
        int timeoutMs = 1000,
        int maxConcurrency = 16,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(host) || host.Any(char.IsControl))
            throw new ArgumentException("Enter one hostname or IP address to scan.", nameof(host));
        if (startPort is < 1 or > 65535 || endPort is < 1 or > 65535 || endPort < startPort)
            throw new ArgumentOutOfRangeException(nameof(startPort), "Enter an ordered TCP port range from 1 to 65535.");
        if (endPort - startPort + 1 > 256)
            throw new ArgumentException("A single scan is limited to 256 explicitly selected ports.", nameof(endPort));
        if (timeoutMs is < 100 or > 10_000)
            throw new ArgumentOutOfRangeException(nameof(timeoutMs), "Port probe timeout must be between 100 and 10000 ms.");
        if (maxConcurrency is < 1 or > 32)
            throw new ArgumentOutOfRangeException(nameof(maxConcurrency), "Port scan concurrency must be between 1 and 32.");

        var results = new System.Collections.Concurrent.ConcurrentBag<TcpPortScanResult>();
        await Parallel.ForEachAsync(
            Enumerable.Range(startPort, endPort - startPort + 1),
            new ParallelOptions { MaxDegreeOfParallelism = maxConcurrency, CancellationToken = cancellationToken },
            async (port, token) =>
            {
                using var client = new TcpClient();
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                timeout.CancelAfter(timeoutMs);
                var timer = Stopwatch.StartNew();
                string state;
                long? responseTime = null;
                try
                {
                    await client.ConnectAsync(host, port, timeout.Token).ConfigureAwait(false);
                    timer.Stop();
                    state = "Open";
                    responseTime = timer.ElapsedMilliseconds;
                }
                catch (SocketException exception)
                {
                    timer.Stop();
                    state = exception.SocketErrorCode == SocketError.ConnectionRefused ? "Closed" : "Unreachable";
                    responseTime = timer.ElapsedMilliseconds;
                }
                catch (OperationCanceledException) when (!token.IsCancellationRequested)
                {
                    timer.Stop();
                    state = "Filtered/timeout";
                    responseTime = timer.ElapsedMilliseconds;
                }

                results.Add(new TcpPortScanResult(port, GetCommonTcpServiceName(port), state, responseTime));
            }).ConfigureAwait(false);

        cancellationToken.ThrowIfCancellationRequested();
        return results.OrderBy(result => result.Port).ToArray();
    }

    public static string GetCommonTcpServiceName(int port) => port switch
    {
        20 => "FTP data",
        21 => "FTP",
        22 => "SSH",
        23 => "Telnet",
        25 => "SMTP",
        53 => "DNS",
        80 => "HTTP",
        110 => "POP3",
        143 => "IMAP",
        443 => "HTTPS",
        445 => "SMB",
        465 => "SMTPS",
        587 => "SMTP submission",
        993 => "IMAPS",
        995 => "POP3S",
        1433 => "Microsoft SQL Server",
        3306 => "MySQL",
        3389 => "RDP",
        5432 => "PostgreSQL",
        5900 => "VNC",
        8080 => "HTTP alternate",
        8291 => "MikroTik WinBox",
        8728 => "MikroTik API",
        8729 => "MikroTik API-SSL",
        _ => "Unknown"
    };

    public static async Task<string> HttpCheckAsync(string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https"))
            throw new ArgumentException("Enter a valid HTTP or HTTPS URL.");
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        using var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead);
        return $"HTTP {(int)response.StatusCode} {response.ReasonPhrase} · {response.Headers.Server?.ToString() ?? "Server header not provided"}";
    }

    public static async Task<double> MeasureDownloadMbpsAsync(long bytes = 5_000_000)
    {
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        var timer = Stopwatch.StartNew();
        using var response = await client.GetAsync($"https://speed.cloudflare.com/__down?bytes={bytes}", HttpCompletionOption.ResponseHeadersRead);
        response.EnsureSuccessStatusCode();
        await using var stream = await response.Content.ReadAsStreamAsync();
        var buffer = new byte[64 * 1024];
        long total = 0;
        int read;
        while ((read = await stream.ReadAsync(buffer)) > 0) total += read;
        timer.Stop();
        return total * 8d / timer.Elapsed.TotalSeconds / 1_000_000d;
    }

    public static async Task<double> MeasureUploadMbpsAsync(int bytes = 2_000_000, CancellationToken cancellationToken = default)
    {
        if (bytes is < 64_000 or > 5_000_000)
            throw new ArgumentOutOfRangeException(nameof(bytes), "Upload measurement size must be between 64 KB and 5 MB.");
        var payload = RandomNumberGenerator.GetBytes(bytes);
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        using var content = new ByteArrayContent(payload);
        content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/octet-stream");
        var timer = Stopwatch.StartNew();
        using var response = await client.PostAsync("https://speed.cloudflare.com/__up", content, cancellationToken);
        response.EnsureSuccessStatusCode();
        timer.Stop();
        return bytes * 8d / timer.Elapsed.TotalSeconds / 1_000_000d;
    }

    public static async Task<DnsPerformanceResult> MeasureDnsAsync(string hostname, int count = 5, CancellationToken cancellationToken = default)
    {
        if (count is < 1 or > 20) throw new ArgumentOutOfRangeException(nameof(count), "DNS sample count must be between 1 and 20.");
        var timings = new List<double>(count);
        IReadOnlyList<IPAddress> addresses = Array.Empty<IPAddress>();
        string? error = null;
        for (var index = 0; index < count; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var timer = Stopwatch.StartNew();
            try
            {
                addresses = await DnsLookupAsync(hostname);
                timer.Stop();
                timings.Add(timer.Elapsed.TotalMilliseconds);
            }
            catch (Exception exception) when (exception is SocketException or ArgumentException)
            {
                timer.Stop();
                error = exception.Message;
            }
        }
        return new DnsPerformanceResult(count, timings.Count, timings.Count == 0 ? null : timings.Average(), addresses.Select(address => address.ToString()).Distinct().ToArray(), error);
    }

    public static async Task<IPAddress> GetPublicIpv4Async(CancellationToken cancellationToken = default)
    {
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        using var response = await client.GetAsync("https://www.cloudflare.com/cdn-cgi/trace", cancellationToken);
        response.EnsureSuccessStatusCode();
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        var match = Regex.Match(body, @"(?:^|\n)ip=([^\r\n]+)");
        if (!match.Success || !IPAddress.TryParse(match.Groups[1].Value, out var address) || address.AddressFamily != AddressFamily.InterNetwork)
            throw new InvalidDataException("Public IP endpoint did not return a valid IPv4 address.");
        return address;
    }

    public static async Task<TlsCertificateDetails> InspectTlsCertificateAsync(string host, int port = 443, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(host) || host.Any(char.IsControl)) throw new ArgumentException("TLS host is invalid.", nameof(host));
        if (port is < 1 or > 65535) throw new ArgumentOutOfRangeException(nameof(port));
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(8));
        using var tcp = new TcpClient();
        await tcp.ConnectAsync(host, port, timeout.Token);
        using var tls = new SslStream(tcp.GetStream());
        await tls.AuthenticateAsClientAsync(new SslClientAuthenticationOptions { TargetHost = host, EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13 }, timeout.Token);
        if (tls.RemoteCertificate is null) throw new AuthenticationException("TLS peer did not provide a certificate.");
        using var certificate = new X509Certificate2(tls.RemoteCertificate);
        return new TlsCertificateDetails(host, certificate.Subject, certificate.Issuer, certificate.NotBefore, certificate.NotAfter, tls.SslProtocol.ToString(), certificate.NotAfter.ToUniversalTime() < DateTime.UtcNow);
    }

    public static async Task<MtuProbeResult> ProbePathMtuAsync(string host, int timeoutMs = 1500, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(host) || host.Any(char.IsControl)) throw new ArgumentException("Target host is invalid.", nameof(host));
        var address = (await Dns.GetHostAddressesAsync(host, cancellationToken)).FirstOrDefault(candidate => candidate.AddressFamily == AddressFamily.InterNetwork)
            ?? throw new InvalidOperationException("Target has no IPv4 address for an IPv4 MTU test.");
        using var ping = new Ping();
        var low = 0;
        var high = 1472;
        while (low < high)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var size = (low + high + 1) / 2;
            try
            {
                var reply = await ping.SendPingAsync(address, timeoutMs, new byte[size], new PingOptions(64, true));
                if (reply.Status == IPStatus.Success) low = size;
                else high = size - 1;
            }
            catch (PingException) { high = size - 1; }
        }
        if (low == 0)
            throw new InvalidOperationException("Path MTU is inconclusive because no non-fragmenting ICMP payload received a response.");
        return new MtuProbeResult(low, low + 28, host);
    }

    public static byte[] BuildWakeOnLanPacket(string macAddress)
    {
        var hex = (macAddress ?? "").Replace(":", "", StringComparison.Ordinal).Replace("-", "", StringComparison.Ordinal);
        byte[] mac;
        try { mac = Convert.FromHexString(hex); }
        catch (FormatException) { throw new ArgumentException("Enter a valid 6-byte MAC address.", nameof(macAddress)); }
        if (hex.Length != 12 || mac.Length != 6)
            throw new ArgumentException("Enter a valid 6-byte MAC address.", nameof(macAddress));
        var packet = new byte[102];
        Array.Fill(packet, (byte)0xFF, 0, 6);
        for (var offset = 6; offset < packet.Length; offset += mac.Length) Buffer.BlockCopy(mac, 0, packet, offset, mac.Length);
        return packet;
    }

    public static async Task SendWakeOnLanAsync(string macAddress, IPAddress broadcastAddress, int port = 9, CancellationToken cancellationToken = default)
    {
        if (broadcastAddress.AddressFamily != AddressFamily.InterNetwork) throw new ArgumentException("Wake-on-LAN broadcast address must be IPv4.", nameof(broadcastAddress));
        if (!IsPrivateIpv4(broadcastAddress)) throw new ArgumentException("Wake-on-LAN is limited to private local broadcast destinations.", nameof(broadcastAddress));
        if (broadcastAddress.GetAddressBytes()[3] != 255) throw new ArgumentException("Wake-on-LAN destination must be the /24 broadcast address ending in .255.", nameof(broadcastAddress));
        if (port is < 1 or > 65535) throw new ArgumentOutOfRangeException(nameof(port));
        var packet = BuildWakeOnLanPacket(macAddress);
        using var udp = new UdpClient(AddressFamily.InterNetwork) { EnableBroadcast = true };
        await udp.SendAsync(packet, new IPEndPoint(broadcastAddress, port), cancellationToken);
    }

    public static async Task<IReadOnlyList<WifiAccessPoint>> ScanWifiAsync()
    {
        if (!OperatingSystem.IsWindows()) throw new PlatformNotSupportedException("Windows WLAN scanning is available only on Windows.");
        using var process = new Process
        {
            StartInfo = new ProcessStartInfo("netsh", "wlan show networks mode=bssid")
            {
                RedirectStandardOutput = true, RedirectStandardError = true, UseShellExecute = false, CreateNoWindow = true
            }
        };
        process.Start();
        var outputTask = process.StandardOutput.ReadToEndAsync();
        await process.WaitForExitAsync();
        var output = await outputTask;
        if (process.ExitCode != 0) throw new InvalidOperationException("Windows WLAN scan failed. Check that a wireless adapter is available.");
        var points = new List<WifiAccessPoint>();
        string? ssid = null;
        var auth = "Unknown";
        var bssid = "Unknown";
        var band = "Unknown";
        var radio = "Unknown";
        int? channel = null;
        int? signal = null;
        foreach (var line in output.Split(Environment.NewLine))
        {
            var match = Regex.Match(line, @"^\s*SSID\s+\d+\s*:\s*(.*)$", RegexOptions.IgnoreCase);
            if (match.Success)
            {
                ssid = match.Groups[1].Value.Trim(); auth = "Unknown"; bssid = "Unknown"; band = "Unknown"; radio = "Unknown"; channel = null; signal = null; continue;
            }
            match = Regex.Match(line, @"^\s*Authentication\s*:\s*(.*)$", RegexOptions.IgnoreCase);
            if (match.Success) auth = match.Groups[1].Value.Trim();
            match = Regex.Match(line, @"^\s*BSSID\s+\d+\s*:\s*([0-9A-Fa-f:-]+)", RegexOptions.IgnoreCase);
            if (match.Success)
            {
                bssid = match.Groups[1].Value.ToUpperInvariant();
                continue;
            }
            match = Regex.Match(line, @"^\s*Band\s*:\s*(.*)$", RegexOptions.IgnoreCase);
            if (match.Success)
            {
                band = match.Groups[1].Value.Trim();
                radio = band.Contains("2.4", StringComparison.Ordinal) ? "802.11 2.4 GHz"
                    : band.Contains("5", StringComparison.Ordinal) ? "802.11 5 GHz"
                    : band.Contains("6", StringComparison.Ordinal) ? "802.11 6 GHz"
                    : "Unknown";
            }
            match = Regex.Match(line, @"^\s*Channel\s*:\s*(\d+)", RegexOptions.IgnoreCase);
            if (match.Success && int.TryParse(match.Groups[1].Value, out var parsedChannel)) channel = parsedChannel;
            match = Regex.Match(line, @"^\s*Signal\s*:\s*(\d+)%", RegexOptions.IgnoreCase);
            if (match.Success && int.TryParse(match.Groups[1].Value, out var parsedSignal))
            {
                signal = parsedSignal;
                if (!string.IsNullOrWhiteSpace(ssid))
                    points.Add(new WifiAccessPoint(ssid, bssid, auth, channel, signal, band, radio));
            }
        }
        return points
            .GroupBy(point => new { point.Ssid, point.Bssid, point.Authentication, point.Channel, point.SignalPercent, point.Band, point.RadioType })
            .Select(group => group.First())
            .ToArray();
    }

    private static async Task<string> ResolveHostNameAsync(IPAddress address, CancellationToken cancellationToken)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromMilliseconds(700));
        try { return (await Dns.GetHostEntryAsync(address.ToString(), timeout.Token).ConfigureAwait(false)).HostName; }
        catch (Exception exception) when (exception is SocketException or OperationCanceledException)
        {
            cancellationToken.ThrowIfCancellationRequested();
            return "";
        }
    }

    private static string GetMacAddress(IPAddress address)
    {
        var destination = ToUInt32(address.GetAddressBytes());
        var mac = new byte[6];
        var length = (uint)mac.Length;
        return SendARP(destination, 0, mac, ref length) == 0 && length >= 6 ? string.Join(":", mac.Select(value => value.ToString("X2"))) : "";
    }

    private static uint ToUInt32(byte[] bytes) => BitConverter.ToUInt32(bytes.Reverse().ToArray());

    private static string IdentifyManufacturer(string macAddress)
    {
        if (string.IsNullOrWhiteSpace(macAddress)) return "Unknown";
        var oui = macAddress.Replace(":", "", StringComparison.Ordinal).Replace("-", "", StringComparison.Ordinal).ToUpperInvariant();
        if (oui.Length < 6) return "Unknown";
        return oui[..6] switch
        {
            "0017A4" or "2C3B78" or "4C5E0C" or "6C3B6B" or "DC2C6E" => "MikroTik",
            "001A11" or "001D09" or "001F5B" or "3C222A" => "Google",
            "00155D" or "001B21" or "005056" or "000C29" or "080027" => "VMware/Virtualization",
            "F0D5BF" or "A4B1C1" or "7C8D" => "Apple",
            "8C8590" or "9CFC01" or "ACDE48" => "Samsung",
            "D8F0F2" or "E8DE27" or "18D949" => "Espressif/IoT",
            _ => "Unverified vendor"
        };
    }

    private static string InferDeviceType(string hostname, string manufacturer)
    {
        var text = $"{hostname} {manufacturer}".ToLowerInvariant();
        if (text.Contains("mikrotik") || text.Contains("router") || text.Contains("gateway") || text.Contains("mikrotik")) return "Router (inferred)";
        if (text.Contains("printer") || text.Contains("hp")) return "Printer (inferred)";
        if (text.Contains("camera") || text.Contains("nvr") || text.Contains("ipc")) return "Camera/NVR (inferred)";
        if (text.Contains("phone") || text.Contains("android") || text.Contains("iphone") || text.Contains("samsung") || text.Contains("google")) return "Mobile device (inferred)";
        if (text.Contains("pc") || text.Contains("desktop") || text.Contains("laptop") || text.Contains("vmware")) return "Computer/Virtual machine (inferred)";
        if (text.Contains("esp") || text.Contains("iot")) return "IoT device (inferred)";
        return "Unclassified";
    }
    private static IPAddress FromUInt32(uint value) => new(BitConverter.GetBytes(value).Reverse().ToArray());

    private static bool IsPrivateIpv4(IPAddress address)
    {
        var bytes = address.GetAddressBytes();
        return bytes[0] == 10 ||
               bytes[0] == 172 && bytes[1] is >= 16 and <= 31 ||
               bytes[0] == 192 && bytes[1] == 168;
    }

    [DllImport("iphlpapi.dll", ExactSpelling = true)]
    private static extern int SendARP(uint destinationIp, uint sourceIp, byte[] macAddress, ref uint physicalAddressLength);
}