using System.ComponentModel;
using System.Windows;
using MatrixConnector.Core;
using Forms = System.Windows.Forms;

namespace MatrixConnector.Wpf;

public partial class MainWindow : Window
{
    private readonly Forms.NotifyIcon _trayIcon;

    public MainWindow()
    {
        InitializeComponent();
        _trayIcon = new Forms.NotifyIcon { Text = "MATRIX Router Connector", Visible = true };
        _trayIcon.DoubleClick += (_, _) => { Show(); WindowState = WindowState.Normal; Activate(); };
        LoadStatus();
    }

    private void LoadStatus()
    {
        var config = new SecureStorage().Load();
        if (config is null)
        {
            ConnectionBadge.Text = "Offline";
            ActivityText.Text = "Pairing has not been completed.";
            return;
        }
        RouterUrl.Text = config.RouterUrl;
        RouterUsername.Text = config.RouterUsername;
        ConnectionBadge.Text = "Configured";
        ActivityText.Text = $"Connector {config.AgentId} is configured and ready.";
        LastSyncText.Text = "Configured locally";
    }

    private async void Pair_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var pairingCode = PairingCode.Text.Trim().ToUpperInvariant();
            if (!System.Text.RegularExpressions.Regex.IsMatch(pairingCode, "^[A-Z0-9]{10}$")) throw new InvalidOperationException("Enter the 10-character MATRIX pairing code.");
            var api = new MatrixApiClient();
            var enrollment = await api.PairAsync(pairingCode);
            var host = new Uri(RouterUrl.Text).Host;
            var snapshot = await new RouterClient().ConnectAsync(host, RouterUsername.Text, RouterPassword.Password);
            var config = new ConnectorConfig { AgentId = enrollment.AgentId, EnrollmentToken = enrollment.EnrollmentToken, RouterUrl = RouterUrl.Text, RouterUsername = RouterUsername.Text, RouterPassword = RouterPassword.Password };
            new SecureStorage().Save(config);
            api.SetCredentials(enrollment.AgentId, enrollment.EnrollmentToken);
            await api.HeartbeatAsync(new { agentId = enrollment.AgentId, model = snapshot.Model, routerosVersion = snapshot.Version, cpuUsage = snapshot.CpuLoad, memoryUsagePercent = snapshot.TotalMemory is > 0 ? (double)(100d * (1d - (snapshot.FreeMemory ?? 0) / (double)snapshot.TotalMemory)) : (double?)null, uptimeSeconds = 0, activeUsers = 0 });
            ConnectionBadge.Text = "Connected";
            LastSyncText.Text = "Pairing completed";
            SyncText.Text = DateTime.Now.ToString("HH:mm");
            ActivityText.Text = $"Verified RouterOS {snapshot.Version} on {snapshot.Identity}.";
        }
        catch (Exception exception)
        {
            ConnectionBadge.Text = "Error";
            ActivityText.Text = exception.Message;
        }
    }

    private async void Discover_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var candidates = await new NetworkDiscovery().ScanAsync();
            DiscoveryGrid.ItemsSource = candidates.Select(candidate => new { candidate.Host, PortText = string.Join(", ", candidate.Ports), candidate.ApiAvailable, candidate.RestAvailable }).ToList();
            RouterCountText.Text = candidates.Count(candidate => candidate.ApiAvailable).ToString();
            ActivityText.Text = $"Discovery completed: {candidates.Count} reachable device(s).";
        }
        catch (Exception exception) { ActivityText.Text = exception.Message; }
    }

    private async void Sync_Click(object sender, RoutedEventArgs e)
    {
        var config = new SecureStorage().Load();
        if (config is null) { ActivityText.Text = "Pair this connector before synchronization."; return; }
        try
        {
            var host = new Uri(config.RouterUrl).Host;
            var snapshot = await new RouterClient().ConnectAsync(host, config.RouterUsername, config.RouterPassword);
            var api = new MatrixApiClient();
            api.SetCredentials(config.AgentId, config.EnrollmentToken);
            await api.SnapshotAsync(new { router = snapshot });
            SyncText.Text = DateTime.Now.ToString("HH:mm");
            LastSyncText.Text = "Synchronized locally";
            ActivityText.Text = "Synchronization completed successfully.";
        }
        catch (Exception exception) { ActivityText.Text = exception.Message; }
    }

    private void Restart_Click(object sender, RoutedEventArgs e) { ActivityText.Text = "Connector restart requested."; }

    private void Window_Closing(object? sender, CancelEventArgs e)
    {
        e.Cancel = true;
        Hide();
        _trayIcon.ShowBalloonTip(2000, "MATRIX Connector", "The connector is still running in the system tray.", Forms.ToolTipIcon.Info);
    }
}
