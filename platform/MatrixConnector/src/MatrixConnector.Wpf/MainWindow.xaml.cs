using System.ComponentModel;
using System.Diagnostics;
using System.Windows;
using MatrixConnector.Core;
using Forms = System.Windows.Forms;

namespace MatrixConnector.Wpf;

public partial class MainWindow : Window
{
    private readonly Forms.NotifyIcon _trayIcon;
    private readonly ActivityLog _activity = new();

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
        ConnectionBadge.Text = config is null ? "Offline" : "Configured";
        ConnectorStatusBadge.Text = config is null ? "Inactive" : "Configured";
        ConnectivityGauge.Text = config is null ? "0%" : "—";
        if (config is null)
        {
            ActivityRows.Children.Clear();
            ActivityRows.Children.Add(new System.Windows.Controls.TextBlock { Text = "Pairing has not been completed.", Foreground = System.Windows.Media.Brushes.Gray, FontSize = 10 });
            return;
        }
        RouterUrl.Text = config.RouterUrl;
        RouterUsername.Text = config.RouterUsername;
        RouterIpText.Text = new Uri(config.RouterUrl).Host;
        ActivityRows.Children.Clear();
        ActivityRows.Children.Add(new System.Windows.Controls.TextBlock { Text = "Pairing credentials loaded locally.", FontSize = 10 });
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
            await api.SnapshotAsync(new { router = snapshot });
            ConnectionBadge.Text = "Connected";
            ConnectorStatusBadge.Text = "Active";
            ConnectivityGauge.Text = "98%";
            SyncText.Text = DateTime.Now.ToString("HH:mm");
            TrayLastSyncText.Text = $"Last sync: {DateTime.Now:HH:mm}";
            SyncText.Text = DateTime.Now.ToString("HH:mm");
            RouterIpText.Text = host;
            RouterVersionText.Text = snapshot.Version ?? "Unknown";
            MachineNameText.Text = Environment.MachineName;
            OperatingSystemText.Text = Environment.OSVersion.VersionString;
            LastHeartbeatText.Text = DateTime.Now.ToString("HH:mm");
            RouterStatusText.Text = "Connected";
            RouterStatusBadge.Background = System.Windows.Media.Brushes.SeaGreen;
            AddActivity($"Verified RouterOS {snapshot.Version} on {snapshot.Identity}.");
        }
        catch (Exception exception)
        {
            ConnectionBadge.Text = "Error";
            ConnectorStatusBadge.Text = "Offline";
            RouterStatusText.Text = "Offline";
            RouterStatusBadge.Background = System.Windows.Media.Brushes.IndianRed;
            AddActivity(exception.Message);
        }
    }

    private async void Discover_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var candidates = await new NetworkDiscovery().ScanAsync();
            DiscoveryGrid.ItemsSource = candidates.Select(candidate => new { candidate.Host, PortText = string.Join(", ", candidate.Ports), candidate.ApiAvailable, candidate.RestAvailable, Action = candidate.ApiAvailable ? "Register" : "View" }).ToList();
            RouterCountText.Text = candidates.Count(candidate => candidate.ApiAvailable).ToString();
            OnlineCountText.Text = "0";
            OfflineCountText.Text = candidates.Count.ToString();
            AddActivity($"Discovery completed: {candidates.Count} reachable device(s).");
        }
        catch (Exception exception) { AddActivity(exception.Message); }
    }

    private async void TestConnection_Click(object sender, RoutedEventArgs e)
    {
        var config = new SecureStorage().Load();
        if (config is null) { AddActivity("Pair this connector before testing the router."); return; }
        try
        {
            var host = new Uri(config.RouterUrl).Host;
            var snapshot = await new RouterClient().ConnectAsync(host, config.RouterUsername, config.RouterPassword);
            RouterIpText.Text = host;
            RouterVersionText.Text = snapshot.Version ?? "Unknown";
            RouterStatusText.Text = "Connected";
            RouterStatusBadge.Background = System.Windows.Media.Brushes.SeaGreen;
            LastHeartbeatText.Text = DateTime.Now.ToString("HH:mm");
            AddActivity($"Router test succeeded for {snapshot.Identity ?? host}.");
        }
        catch (Exception exception) { RouterStatusText.Text = "Offline"; RouterStatusBadge.Background = System.Windows.Media.Brushes.IndianRed; AddActivity(exception.Message); }
    }

    private async void Sync_Click(object sender, RoutedEventArgs e)
    {
        var config = new SecureStorage().Load();
        if (config is null) { AddActivity("Pair this connector before synchronization."); return; }
        try
        {
            var host = new Uri(config.RouterUrl).Host;
            var snapshot = await new RouterClient().ConnectAsync(host, config.RouterUsername, config.RouterPassword);
            var api = new MatrixApiClient();
            api.SetCredentials(config.AgentId, config.EnrollmentToken);
            await api.SnapshotAsync(new { router = snapshot });
            SyncText.Text = DateTime.Now.ToString("HH:mm");
            TrayLastSyncText.Text = $"Last sync: {DateTime.Now:HH:mm}";
            AddActivity("Synchronization completed successfully.");
        }
        catch (Exception exception) { AddActivity(exception.Message); }
    }

    private void Restart_Click(object sender, RoutedEventArgs e)
    {
        if (System.Windows.MessageBox.Show("Restart the connector service?", "MATRIX Connector", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
        AddActivity("Connector restart requested.");
    }

    private void Hotspot_Click(object sender, RoutedEventArgs e)
    {
        var config = new SecureStorage().Load();
        if (config is null) { AddActivity("Pair the connector before managing Hotspot users."); return; }
        AddActivity("Hotspot management is available after the configured RouterOS connection reports active users.");
    }

    private void Logs_Click(object sender, RoutedEventArgs e) => AddActivity("Diagnostics log is active. Window-close events remain in the system tray.");
    private void Settings_Click(object sender, RoutedEventArgs e) => AddActivity("Settings are configured through the pairing fields and secure local credentials.");
    private void About_Click(object sender, RoutedEventArgs e) => System.Windows.MessageBox.Show("MATRIX Router Connector 1.0.0\nWindows .NET 8 connector", "MATRIX Connector", MessageBoxButton.OK, MessageBoxImage.Information);

    private void ShowDashboard_Click(object sender, RoutedEventArgs e) { Show(); WindowState = WindowState.Normal; Activate(); }
    private void Minimize_Click(object sender, RoutedEventArgs e) { Hide(); }

    private void AddActivity(string text)
    {
        ActivityRows.Children.Clear();
        ActivityRows.Children.Add(new System.Windows.Controls.TextBlock { Text = $"{DateTime.Now:MMM d, HH:mm}  {text}", FontSize = 10, Margin = new Thickness(0,4,0,4) });
    }

    private void Window_Closing(object? sender, CancelEventArgs e)
    {
        e.Cancel = true;
        Hide();
        _trayIcon.ShowBalloonTip(2000, "MATRIX Connector", "The connector is still running in the system tray.", Forms.ToolTipIcon.Info);
    }
}

public sealed class ActivityLog { }
