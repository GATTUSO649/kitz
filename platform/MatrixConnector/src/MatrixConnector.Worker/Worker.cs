using MatrixConnector.Core;

namespace MatrixConnector.Worker;

public sealed class Worker : BackgroundService
{
    private readonly ILogger<Worker> _logger;

    public Worker(ILogger<Worker> logger)
    {
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var storage = new SecureStorage();
        var config = storage.Load();
        if (config is null)
        {
            _logger.LogWarning("MATRIX Connector is not paired.");
            while (!stoppingToken.IsCancellationRequested) await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
            return;
        }

        var api = new MatrixApiClient();
        api.SetCredentials(config.AgentId, config.EnrollmentToken);
        var router = new RouterClient();

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var host = new Uri(config.RouterUrl).Host;
                var snapshot = await router.ConnectAsync(host, config.RouterUsername, config.RouterPassword, stoppingToken);
                await api.HeartbeatAsync(new
                {
                    agentId = config.AgentId,
                    model = snapshot.Model,
                    routerosVersion = snapshot.Version,
                    uptimeSeconds = 0,
                    cpuUsage = snapshot.CpuLoad,
                    memoryUsagePercent = snapshot.TotalMemory is > 0
                        ? (double)(100d * (1d - (snapshot.FreeMemory ?? 0) / (double)snapshot.TotalMemory))
                        : (double?)null,
                    activeUsers = 0,
                });
                var active = await router.GetRowsAsync(host, config.RouterUsername, config.RouterPassword, "/ip/hotspot/active/print", stoppingToken);
                await api.SnapshotAsync(new
                {
                    router = snapshot,
                    interfaces = Array.Empty<object>(),
                    hotspotUsers = Array.Empty<object>(),
                    hotspotActive = active,
                });

                var command = await api.GetCommandAsync();
                if (command is not null)
                {
                    try
                    {
                        if (command.Type == "system.restart")
                        {
                            await router.GetRowsAsync(host, config.RouterUsername, config.RouterPassword, "/system/reboot", stoppingToken);
                        }
                        else if (command.Type == "hotspot.list.profiles")
                        {
                            var profiles = await router.GetRowsAsync(host, config.RouterUsername, config.RouterPassword, "/ip/hotspot/user/profile/print", stoppingToken);
                            await api.AcknowledgeAsync(command.Id, true, new { profiles });
                        }
                        else
                        {
                            await api.AcknowledgeAsync(command.Id, false, null, $"Unsupported command: {command.Type}");
                        }
                    }
                    catch (Exception exception)
                    {
                        await api.AcknowledgeAsync(command.Id, false, null, exception.Message);
                    }
                }
            }
            catch (Exception exception)
            {
                _logger.LogError(exception, "MATRIX connector cycle failed.");
            }

            await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken);
        }
    }
}
