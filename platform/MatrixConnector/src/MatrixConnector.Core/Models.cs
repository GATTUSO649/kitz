using System.Text.Json.Serialization;

namespace MatrixConnector.Core;

public sealed class ConnectorConfig
{
    public string AgentId { get; set; } = "";
    public string EnrollmentToken { get; set; } = "";
    public string RouterUrl { get; set; } = "";
    public string RouterUsername { get; set; } = "";
    public string RouterPassword { get; set; } = "";
}

public sealed class RouterCandidate
{
    public string Host { get; init; } = "";
    public int[] Ports { get; init; } = [];
    public bool RestAvailable { get; init; }
    public bool ApiAvailable { get; init; }
}

public sealed class RouterSnapshot
{
    public string? Identity { get; init; }
    public string? Model { get; init; }
    public string? Version { get; init; }
    public string? Architecture { get; init; }
    public int? CpuLoad { get; init; }
    public long? TotalMemory { get; init; }
    public long? FreeMemory { get; init; }
    public string? Uptime { get; init; }
    public bool Authenticated { get; init; }
}

public sealed class MatrixCommand
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("type")] public string Type { get; set; } = "";
    [JsonPropertyName("payload")] public Dictionary<string, object?> Payload { get; set; } = new();
}
