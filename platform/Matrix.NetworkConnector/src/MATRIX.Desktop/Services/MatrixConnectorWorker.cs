using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;

namespace MATRIX.Desktop.Services;

public sealed record MatrixConnectorBootstrap(string AgentId, string EnrollmentToken);

public sealed class MatrixConnectorWorker : IAsyncDisposable
{
    private readonly HttpClient _http;
    private readonly MatrixConnectorCredentials _credentials;
    private readonly Func<CancellationToken, Task<RouterOsApiClient?>> _getRouter;
    private readonly CancellationTokenSource _cancellation = new();
    private readonly LocalDatabase _commandLedger;
    private readonly Task _worker;
    private int _disposed;

    public MatrixConnectorWorker(Uri baseAddress, MatrixConnectorCredentials credentials, Func<CancellationToken, Task<RouterOsApiClient?>> getRouter, HttpMessageHandler? handler = null, LocalDatabase? commandLedger = null)
    {
        if (!baseAddress.IsAbsoluteUri || baseAddress.Scheme != Uri.UriSchemeHttps)
            throw new ArgumentException("MATRIX connector API must use HTTPS.", nameof(baseAddress));
        _credentials = credentials ?? throw new ArgumentNullException(nameof(credentials));
        _getRouter = getRouter ?? throw new ArgumentNullException(nameof(getRouter));
        _commandLedger = commandLedger ?? new LocalDatabase();
        _http = handler is null
            ? new HttpClient { BaseAddress = new Uri(baseAddress.AbsoluteUri.TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(20) }
            : new HttpClient(handler, true) { BaseAddress = new Uri(baseAddress.AbsoluteUri.TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(20) };
        _worker = RunAsync(_cancellation.Token);
    }

    public static async Task<MatrixConnectorBootstrap> BootstrapAsync(Uri baseAddress, string agentId, string setupCode, CancellationToken cancellationToken = default)
    {
        if (!baseAddress.IsAbsoluteUri || baseAddress.Scheme != Uri.UriSchemeHttps)
            throw new ArgumentException("MATRIX connector API must use HTTPS.", nameof(baseAddress));
        using var client = new HttpClient { BaseAddress = new Uri(baseAddress.AbsoluteUri.TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(20) };
        using var request = new HttpRequestMessage(HttpMethod.Post, "api/v1/matrix/connector/bootstrap");
        request.Headers.Add("x-matrix-agent-id", agentId);
        request.Headers.Add("x-matrix-pairing-code", setupCode);
        using var response = await client.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException(await ReadErrorAsync(response, cancellationToken));
        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
        var data = document.RootElement.GetProperty("data");
        return new MatrixConnectorBootstrap(data.GetProperty("agentId").GetString()!, data.GetProperty("enrollmentToken").GetString()!);
    }

    private async Task RunAsync(CancellationToken cancellationToken)
    {
        var lastHeartbeat = DateTimeOffset.MinValue;
        var lastSnapshot = DateTimeOffset.MinValue;
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                var now = DateTimeOffset.UtcNow;
                if (now - lastHeartbeat >= TimeSpan.FromSeconds(30))
                {
                    await SendHeartbeatAsync(cancellationToken);
                    lastHeartbeat = now;
                }
                if (now - lastSnapshot >= TimeSpan.FromMinutes(5))
                {
                    await SendSnapshotAsync(cancellationToken);
                    lastSnapshot = now;
                }
                await PollAndExecuteCommandAsync(cancellationToken);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                await SendLocalEventAsync($"MATRIX connector cycle failed: {exception.Message}", cancellationToken);
            }

            try { await Task.Delay(TimeSpan.FromSeconds(15), cancellationToken); }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested) { break; }
        }
    }

    private async Task SendHeartbeatAsync(CancellationToken cancellationToken)
    {
        var router = await _getRouter(cancellationToken);
        RouterSnapshot? snapshot = null;
        if (router is not null)
            snapshot = await router.VerifyConnectionAsync(cancellationToken);
        using var request = CreateRequest(HttpMethod.Post, "api/v1/matrix/connector/heartbeat");
        request.Content = JsonContent.Create(new
        {
            agentId = _credentials.AgentId,
            routerId = _credentials.RouterId,
            model = snapshot?.Identity,
            routerosVersion = snapshot?.Version,
            uptimeSeconds = 0,
            activeUsers = 0,
            activeSessions = Array.Empty<object>()
        });
        using var response = await _http.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(await ReadErrorAsync(response, cancellationToken));
    }

    private async Task SendSnapshotAsync(CancellationToken cancellationToken)
    {
        var router = await _getRouter(cancellationToken);
        if (router is null) return;
        var snapshot = await router.VerifyConnectionAsync(cancellationToken);
        using var request = CreateRequest(HttpMethod.Post, "api/v1/matrix/connector/snapshots");
        request.Content = JsonContent.Create(new
        {
            snapshotType = "router",
            payload = new
            {
                identity = snapshot.Identity,
                version = snapshot.Version,
                uptime = snapshot.Uptime,
                cpuLoad = snapshot.CpuLoad,
                freeMemory = snapshot.FreeMemory,
                interfaces = snapshot.Interfaces.Select(item => new { item.Id, item.Name, item.Type, item.Running, item.Disabled }).ToArray(),
                detectedRouters = new object[] { }
            },
            collectedAt = DateTime.UtcNow.ToString("O")
        });
        using var response = await _http.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(await ReadErrorAsync(response, cancellationToken));
    }

    private async Task PollAndExecuteCommandAsync(CancellationToken cancellationToken)
    {
        using var request = CreateRequest(HttpMethod.Get, "api/v1/matrix/connector/commands");
        using var response = await _http.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(await ReadErrorAsync(response, cancellationToken));
        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
        var command = document.RootElement.GetProperty("data").GetProperty("command");
        if (command.ValueKind == JsonValueKind.Null) return;
        var id = command.GetProperty("id").GetString()!;
        var type = command.GetProperty("type").GetString()!;
        var payload = command.GetProperty("payload");

        var payloadText = payload.GetRawText();
        var existing = _commandLedger.GetConnectorCommand(id);
        if (existing is not null && existing.Status is "succeeded" or "failed")
        {
            var replayResult = existing.Status == "succeeded" && !string.IsNullOrWhiteSpace(existing.Result)
                ? JsonSerializer.Deserialize<Dictionary<string, object>>(existing.Result)
                : null;
            await AckCommandAsync(id, existing.Status, replayResult, existing.Error, cancellationToken);
            return;
        }

        _commandLedger.StartConnectorCommand(id, _credentials.AgentId, _credentials.RouterId, type, payloadText);
        try
        {
            var result = await ExecuteCommandAsync(type, payload, cancellationToken);
            var resultJson = JsonSerializer.Serialize(result);
            _commandLedger.CompleteConnectorCommand(id, "succeeded", resultJson, null);
            await AckCommandAsync(id, "succeeded", result, null, cancellationToken);
        }
        catch (Exception exception)
        {
            _commandLedger.CompleteConnectorCommand(id, "failed", null, exception.Message);
            await AckCommandAsync(id, "failed", null, exception.Message, cancellationToken);
        }
    }

    private async Task<Dictionary<string, object>> ExecuteCommandAsync(string type, JsonElement payload, CancellationToken cancellationToken)
    {
        var router = await _getRouter(cancellationToken) ?? throw new InvalidOperationException("A live authenticated RouterOS session is required.");
        switch (type)
        {
            case "hotspot.list.profiles":
                var profiles = await router.ReadHotspotProfilesAsync(cancellationToken);
                return new Dictionary<string, object> { ["profiles"] = profiles.Select(row => new Dictionary<string, string>(row)).Cast<object>().ToArray() };

            case "hotspot.disconnect.user":
                var disconnectUsername = payload.GetProperty("username").GetString()?.Trim() ?? throw new InvalidOperationException("Username is required.");
                var active = await router.ReadHotspotSessionsAsync(cancellationToken);
                var session = active.SingleOrDefault(row => string.Equals(row.GetValueOrDefault("user", ""), disconnectUsername, StringComparison.OrdinalIgnoreCase));
                if (session is null) throw new InvalidOperationException("The active hotspot session was not found.");
                await router.DisconnectHotspotSessionAsync(session[".id"]);
                return new Dictionary<string, object> { ["username"] = disconnectUsername, ["disconnected"] = true };

            case "hotspot.sync.package":
                var profileName = payload.TryGetProperty("profileName", out var profile) ? profile.GetString()?.Trim() : null;
                if (string.IsNullOrWhiteSpace(profileName)) throw new InvalidOperationException("Router profile name is required.");
                var existingProfiles = await router.ReadHotspotProfilesAsync(cancellationToken);
                if (!existingProfiles.Any(row => string.Equals(row.GetValueOrDefault("name", ""), profileName, StringComparison.OrdinalIgnoreCase)))
                    await router.AddHotspotProfileAsync(profileName, "", 0, 0, 1, 0, cancellationToken);
                return new Dictionary<string, object> { ["profileName"] = profileName, ["verified"] = true };

            case "hotspot.provision.user":
                var username = payload.GetProperty("username").GetString()?.Trim() ?? throw new InvalidOperationException("Username is required.");
                var provisionProfile = payload.GetProperty("profileName").GetString()?.Trim() ?? throw new InvalidOperationException("Router profile name is required.");
                var password = Convert.ToHexString(RandomNumberGenerator.GetBytes(12)).ToLowerInvariant();
                var user = await router.AddHotspotUserAsync(username, password, provisionProfile, "MATRIX provisioned", cancellationToken);
                return new Dictionary<string, object> { ["username"] = user.GetValueOrDefault("name", username), ["verified"] = true };

            case "hotspot.revoke.user":
            case "hotspot.delete.package":
                var revokeUsername = payload.TryGetProperty("username", out var usernameElement) ? usernameElement.GetString()?.Trim() : null;
                if (!string.IsNullOrWhiteSpace(revokeUsername))
                {
                    var users = await router.ReadHotspotUsersAsync(cancellationToken);
                    var userRow = users.SingleOrDefault(row => string.Equals(row.GetValueOrDefault("name", ""), revokeUsername, StringComparison.OrdinalIgnoreCase));
                    if (userRow is not null) await router.RemoveHotspotUserAsync(userRow[".id"]);
                }
                else if (payload.TryGetProperty("profileName", out var profileElement))
                {
                    var revokeProfile = profileElement.GetString()?.Trim();
                    if (!string.IsNullOrWhiteSpace(revokeProfile))
                    {
                        var profilesToRemove = await router.ReadHotspotProfilesAsync(cancellationToken);
                        var profileRow = profilesToRemove.SingleOrDefault(row => string.Equals(row.GetValueOrDefault("name", ""), revokeProfile, StringComparison.OrdinalIgnoreCase));
                        if (profileRow is not null) await router.RemoveHotspotProfileAsync(profileRow[".id"]);
                    }
                }
                return new Dictionary<string, object> { ["verified"] = true };

            case "system.restart":
                await router.RebootRouterAsync(cancellationToken);
                return new Dictionary<string, object> { ["reboot"] = "issued" };

            default:
                throw new InvalidOperationException($"Unsupported MATRIX connector command: {type}");
        }
    }

    private async Task AckCommandAsync(string id, string status, Dictionary<string, object>? result, string? error, CancellationToken cancellationToken)
    {
        using var request = CreateRequest(HttpMethod.Post, $"api/v1/matrix/connector/commands/{Uri.EscapeDataString(id)}/ack");
        request.Content = JsonContent.Create(new { status, result, error });
        using var response = await _http.SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(await ReadErrorAsync(response, cancellationToken));
    }

    private HttpRequestMessage CreateRequest(HttpMethod method, string path)
    {
        var request = new HttpRequestMessage(method, path);
        request.Headers.Add("x-matrix-agent-id", _credentials.AgentId);
        request.Headers.Add("x-matrix-agent-token", _credentials.EnrollmentToken);
        return request;
    }

    private async Task SendLocalEventAsync(string message, CancellationToken cancellationToken)
    {
        await Task.Run(() => _commandLedger.AddEvent("MATRIX connector", message[..Math.Min(message.Length, 1000)]), cancellationToken);
    }

    private static async Task<string> ReadErrorAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
            if (document.RootElement.TryGetProperty("error", out var error) && error.TryGetProperty("message", out var message))
                return $"MATRIX returned HTTP {(int)response.StatusCode}: {message.GetString()}";
        }
        catch (JsonException) { }
        return $"MATRIX returned HTTP {(int)response.StatusCode}.";
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        _cancellation.Cancel();
        try { await _worker.ConfigureAwait(false); }
        finally { _cancellation.Dispose(); _http.Dispose(); }
    }
}
