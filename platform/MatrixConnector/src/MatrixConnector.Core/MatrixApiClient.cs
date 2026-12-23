using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace MatrixConnector.Core;

public sealed class MatrixApiClient
{
    private readonly HttpClient _http;

    public MatrixApiClient(string baseUrl = "https://matrixx.co.ke")
    {
        _http = new HttpClient { BaseAddress = new Uri(baseUrl), Timeout = TimeSpan.FromSeconds(20) };
    }

    public void SetCredentials(string agentId, string token)
    {
        _http.DefaultRequestHeaders.Remove("x-matrix-agent-id");
        _http.DefaultRequestHeaders.Remove("x-matrix-agent-token");
        _http.DefaultRequestHeaders.TryAddWithoutValidation("x-matrix-agent-id", agentId);
        _http.DefaultRequestHeaders.TryAddWithoutValidation("x-matrix-agent-token", token);
    }

    public async Task<(string AgentId, string EnrollmentToken)> PairAsync(string pairingCode)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/v1/matrix/connector/bootstrap");
        request.Headers.TryAddWithoutValidation("x-matrix-pairing-code", pairingCode);
        using var response = await _http.SendAsync(request);
        var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(payload.GetProperty("error").GetProperty("message").GetString() ?? "MATRIX pairing failed.");
        var data = payload.GetProperty("data");
        return (data.GetProperty("agentId").GetString() ?? "", data.GetProperty("enrollmentToken").GetString() ?? "");
    }

    public async Task HeartbeatAsync(object payload)
    {
        using var response = await _http.PostAsJsonAsync("/api/v1/matrix/connector/heartbeat", payload);
        var text = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(text);
    }

    public async Task<MatrixCommand?> GetCommandAsync()
    {
        using var response = await _http.GetAsync("/api/v1/matrix/connector/commands");
        if (!response.IsSuccessStatusCode) return null;
        var payload = await response.Content.ReadFromJsonAsync<JsonElement>();
        if (!payload.TryGetProperty("data", out var data) || !data.TryGetProperty("command", out var command) || command.ValueKind == JsonValueKind.Null) return null;
        return JsonSerializer.Deserialize<MatrixCommand>(command.GetRawText(), new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
    }

    public async Task AcknowledgeAsync(string commandId, bool succeeded, object? result = null, string? error = null)
    {
        using var response = await _http.PostAsJsonAsync($"/api/v1/matrix/connector/commands/{commandId}/ack", new { status = succeeded ? "succeeded" : "failed", result, error });
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(await response.Content.ReadAsStringAsync());
    }

    public async Task SnapshotAsync(object payload)
    {
        using var response = await _http.PostAsJsonAsync("/api/v1/matrix/connector/snapshots", new { snapshotType = "router", payload });
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(await response.Content.ReadAsStringAsync());
    }

    public async Task SessionsAsync(object payload)
    {
        using var response = await _http.PostAsJsonAsync("/api/v1/matrix/connector/sessions/report", payload);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(await response.Content.ReadAsStringAsync());
    }
}
