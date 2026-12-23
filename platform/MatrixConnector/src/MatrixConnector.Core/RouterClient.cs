using tik4net;

namespace MatrixConnector.Core;

public sealed class RouterClient
{
    public async Task<RouterSnapshot> ConnectAsync(string host, string username, string password, CancellationToken cancellationToken = default)
    {
        return await Task.Run(() =>
        {
            cancellationToken.ThrowIfCancellationRequested();
            using var connection = ConnectionFactory.OpenConnection(TikConnectionType.Api, host, 8728, username, password);
            var command = connection.CreateCommand("/system/resource/print");
            var rows = command.ExecuteList();
            var row = rows.FirstOrDefault();
            if (row is null) throw new InvalidOperationException("RouterOS returned no system resource data.");
            string Value(string key) => row.Words.TryGetValue(key, out var value) ? value : "";
            int? Int(string key) => int.TryParse(Value(key), out var value) ? value : null;
            long? Long(string key) => long.TryParse(Value(key), out var value) ? value : null;
            return new RouterSnapshot
            {
                Identity = Value("identity"),
                Model = Value("board-name"),
                Version = Value("version"),
                Architecture = Value("architecture-name"),
                CpuLoad = Int("cpu-load"),
                TotalMemory = Long("total-memory"),
                FreeMemory = Long("free-memory"),
                Uptime = Value("uptime"),
                Authenticated = true,
            };
        }, cancellationToken);
    }

    public async Task<IReadOnlyList<Dictionary<string, string>>> GetRowsAsync(string host, string username, string password, string commandPath, CancellationToken cancellationToken = default)
    {
        return await Task.Run(() =>
        {
            using var connection = ConnectionFactory.OpenConnection(TikConnectionType.Api, host, 8728, username, password);
            var command = connection.CreateCommand(commandPath);
            return command.ExecuteList().Select(row => row.Words.ToDictionary(pair => pair.Key, pair => pair.Value)).ToList();
        }, cancellationToken);
    }
}
