using System.Threading;

namespace MATRIX.Desktop.Services;

public interface IMonitoringProbe
{
    Task<(bool Success, double? LatencyMs, double? PacketLossPercent, string? Detail)> ProbeAsync(MonitoringTargetRecord target, CancellationToken cancellationToken);
}

public sealed class WindowsMonitoringProbe : IMonitoringProbe
{
    public async Task<(bool Success, double? LatencyMs, double? PacketLossPercent, string? Detail)> ProbeAsync(MonitoringTargetRecord target, CancellationToken cancellationToken)
    {
        if (target.Kind is not ("Ping" or "Gateway" or "Internet"))
        {
            if (target.Kind == "Tcp")
            {
                var parts = target.Target.Split(':', 2);
                if (parts.Length != 2 || !int.TryParse(parts[1], out var port))
                    return (false, null, null, "TCP target must use host:port format.");
                var opened = await NetworkServices.IsTcpPortOpenAsync(parts[0], port, 1500);
                return (opened, opened ? 0 : null, opened ? 0 : 100, opened ? null : "TCP port is not reachable.");
            }
            return (false, null, null, $"Unsupported monitoring kind: {target.Kind}");
        }

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromSeconds(8));
        var metrics = await LatencyMetrics.MeasureAsync(target.Target, target.Kind == "Internet" ? 5 : 3, 1500, timeout.Token);
        var success = metrics.Received > 0;
        var detail = success ? null : "No ICMP replies were received.";
        return (success, metrics.AverageMs, metrics.PacketLossPercent, detail);
    }
}

public sealed class MonitoringWorker : IAsyncDisposable
{
    private readonly LocalDatabase _database;
    private readonly IMonitoringProbe _probe;
    private readonly CancellationTokenSource _cancellation = new();
    private readonly Task _worker;
    private int _disposed;

    public MonitoringWorker(LocalDatabase database, IMonitoringProbe? probe = null)
    {
        _database = database ?? throw new ArgumentNullException(nameof(database));
        _probe = probe ?? new WindowsMonitoringProbe();
        _worker = RunAsync(_cancellation.Token);
    }

    private async Task RunAsync(CancellationToken cancellationToken)
    {
        var nextDue = new Dictionary<string, DateTime>(StringComparer.Ordinal);
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                var now = DateTime.UtcNow;
                var targets = _database.GetMonitoringTargets().Where(target => target.Enabled).ToArray();
                var dueTargets = targets.Where(target =>
                {
                    if (!nextDue.TryGetValue(target.Id, out var dueAt))
                        dueAt = now;
                    return now >= dueAt;
                }).ToArray();
                await Parallel.ForEachAsync(dueTargets, new ParallelOptions
                {
                    CancellationToken = cancellationToken,
                    MaxDegreeOfParallelism = 8
                }, async (target, token) =>
                {
                    nextDue[target.Id] = now.AddSeconds(target.IntervalSeconds);
                    try
                    {
                        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
                        timeout.CancelAfter(TimeSpan.FromSeconds(Math.Min(30, target.IntervalSeconds)));
                        var result = await _probe.ProbeAsync(target, timeout.Token);
                        _database.RecordMonitoringSample(target, result.Success, result.LatencyMs, result.PacketLossPercent, result.Detail);
                    }
                    catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
                    {
                        throw;
                    }
                    catch (Exception exception)
                    {
                        _database.RecordMonitoringSample(target, false, null, 100, exception.Message);
                    }
                });
                _database.PruneMonitoringHistory(TimeSpan.FromDays(30), 100_000);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception exception)
            {
                _database.AddEvent("Monitoring", $"Background monitoring cycle failed: {exception.Message}");
            }

            try
            {
                await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                break;
            }
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        _cancellation.Cancel();
        try { await _worker.ConfigureAwait(false); }
        finally { _cancellation.Dispose(); }
    }
}
