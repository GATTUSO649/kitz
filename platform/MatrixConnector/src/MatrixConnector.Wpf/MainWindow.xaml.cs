using System.ComponentModel;
using System.Diagnostics;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using MatrixConnector.Core;
using Forms = System.Windows.Forms;
using Brushes = System.Windows.Media.Brushes;

namespace MatrixConnector.Wpf;

public partial class MainWindow : Window
{
    private readonly Forms.NotifyIcon _trayIcon;
    private readonly List<string> _activities = new();
    private string _lastSyncLabel = "not reported";

    public MainWindow()
    {
        InitializeComponent();

        _trayIcon = new Forms.NotifyIcon
        {
            Text = "MATRIX Connector",
            Icon = System.Drawing.SystemIcons.Application,
            Visible = true
        };
        _trayIcon.DoubleClick += (_, _) => RestoreFromTray();

        var menu = new Forms.ContextMenuStrip();
        menu.Items.Add("Open", null, (_, _) => RestoreFromTray());
        menu.Items.Add("Exit", null, (_, _) => ExitApplication());
        _trayIcon.ContextMenuStrip = menu;

        LoadStatus();
        _ = LoadServiceStatusAsync();
        MachineNameText.Text = Environment.MachineName;
        OperatingSystemText.Text = Environment.OSVersion.VersionString;
    }

    private void SetConnectorStatus(string ringText, string stateText, bool active)
    {
        ConnectorStatusRingText.Text = ringText;
        ConnectorStateText.Text = stateText;
        ConnectorStatusRingText.Foreground = active ? Brushes.White : Brushes.Gray;
        ConnectorStatusRing.Background = active
            ? new SolidColorBrush(System.Windows.Media.Color.FromRgb(8, 115, 62))
            : Brushes.White;
        ConnectorStatusRing.BorderBrush = active ? Brushes.SeaGreen : Brushes.Gray;
    }

    private void LoadStatus()
    {
        var config = new SecureStorage().Load();
        if (config is null)
        {
            ConnectionBadge.Text = "Offline";
            ConnectorStatusBadge.Text = "Offline";
            SetConnectorStatus("Offline", "Not paired", false);
            RouterStatusText.Text = "Offline";
            RouterStatusBadge.Background = Brushes.Gray;
            RouterIpText.Text = "Not paired";
            SettingsStatusText.Text = "No local secure configuration is stored.";
            return;
        }

        RouterUrl.Text = config.RouterUrl;
        RouterUsername.Text = config.RouterUsername;
        RouterIpText.Text = new Uri(config.RouterUrl).Host;
        ConnectionBadge.Text = "Paired";
        ConnectorStatusBadge.Text = "Paired";
        SetConnectorStatus("Paired", "Paired", false);
        SettingsStatusText.Text = "A local secure configuration is stored.";
    }

    private async Task LoadServiceStatusAsync()
    {
        try
        {
            var process = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = "sc.exe",
                    Arguments = "query MatrixRouterConnector",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true
                }
            };
            process.Start();
            var output = await process.StandardOutput.ReadToEndAsync();
            await process.WaitForExitAsync();

            var state = output.Contains("RUNNING", StringComparison.OrdinalIgnoreCase)
                ? "Running"
                : output.Contains("STOPPED", StringComparison.OrdinalIgnoreCase)
                    ? "Stopped"
                    : "Not found";

            Dispatcher.Invoke(() =>
            {
                ServiceStatusText.Text = state;
                TrayServiceStatus.Text = state == "Running"
                    ? "Service Running"
                    : $"Service {state}";
                TrayServiceStatus.Foreground = state == "Running" ? Brushes.LightGreen : Brushes.LightGray;
            });
        }
        catch
        {
            Dispatcher.Invoke(() =>
            {
                ServiceStatusText.Text = "Unavailable";
                TrayServiceStatus.Text = "Service status unavailable";
            });
        }
    }

    private void SetActiveNav(System.Windows.Controls.Button active)
    {
        foreach (var child in NavStack.Children.OfType<System.Windows.Controls.Button>())
            child.Style = (Style)FindResource("NavButton");

        active.Style = (Style)FindResource("ActiveNavButton");
        UpdateNavContent(ActualWidth);
    }

    private void UpdateNavContent(double windowWidth)
    {
        var iconOnly = windowWidth < 1180;
        foreach (var button in NavStack.Children.OfType<System.Windows.Controls.Button>())
        {
            var label = button.Tag?.ToString() ?? string.Empty;
            var glyph = label switch
            {
                "Dashboard" => "\uE80F",
                "Network Discovery" => "\uE71B",
                "Router Management" => "\uE968",
                "Synchronization" => "\uE895",
                "Hotspot Management" => "\uE702",
                "Logs & Events" => "\uE9F9",
                "Settings" => "\uE713",
                "About" => "\uE946",
                _ => "\uE946"
            };

            button.HorizontalContentAlignment = iconOnly ? System.Windows.HorizontalAlignment.Center : System.Windows.HorizontalAlignment.Left;
            button.Padding = iconOnly ? new Thickness(0) : new Thickness(18, 0, 12, 0);
            var panel = new StackPanel { Orientation = System.Windows.Controls.Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            panel.Children.Add(new TextBlock
            {
                Text = glyph,
                FontFamily = new System.Windows.Media.FontFamily("Segoe MDL2 Assets"),
                FontSize = 16,
                Width = iconOnly ? double.NaN : 28,
                VerticalAlignment = VerticalAlignment.Center,
                TextAlignment = TextAlignment.Center
            });
            if (!iconOnly)
            {
                panel.Children.Add(new TextBlock
                {
                    Text = label,
                    VerticalAlignment = VerticalAlignment.Center
                });
            }
            button.Content = panel;
        }
    }

    private void HideAllViews()
    {
        DashboardView.Visibility = Visibility.Collapsed;
        DiscoveryView.Visibility = Visibility.Collapsed;
        RouterView.Visibility = Visibility.Collapsed;
        SyncView.Visibility = Visibility.Collapsed;
        HotspotView.Visibility = Visibility.Collapsed;
        LogsView.Visibility = Visibility.Collapsed;
        SettingsView.Visibility = Visibility.Collapsed;
        AboutView.Visibility = Visibility.Collapsed;
    }

    private void NavDashboard_Click(object sender, RoutedEventArgs e)
    {
        SetActiveNav(NavDashboard);
        HideAllViews();
        DashboardView.Visibility = Visibility.Visible;
    }

    private void NavDiscovery_Click(object sender, RoutedEventArgs e)
    {
        SetActiveNav(NavDiscovery);
        HideAllViews();
        DiscoveryView.Visibility = Visibility.Visible;
        _ = DiscoverAsync();
    }

    private void NavRouters_Click(object sender, RoutedEventArgs e)
    {
        SetActiveNav(NavRouters);
        HideAllViews();
        RouterView.Visibility = Visibility.Visible;
    }

    private async void NavSync_Click(object sender, RoutedEventArgs e)
    {
        SetActiveNav(NavSync);
        HideAllViews();
        SyncView.Visibility = Visibility.Visible;
        await SyncAsync();
    }

    private void NavHotspots_Click(object sender, RoutedEventArgs e)
    {
        SetActiveNav(NavHotspots);
        HideAllViews();
        HotspotView.Visibility = Visibility.Visible;
        _ = LoadHotspotsAsync();
    }

    private void NavLogs_Click(object sender, RoutedEventArgs e)
    {
        SetActiveNav(NavLogs);
        HideAllViews();
        LogsView.Visibility = Visibility.Visible;
        RefreshFullActivities();
    }

    private void NavSettings_Click(object sender, RoutedEventArgs e)
    {
        SetActiveNav(NavSettings);
        HideAllViews();
        SettingsView.Visibility = Visibility.Visible;
    }

    private void NavAbout_Click(object sender, RoutedEventArgs e)
    {
        SetActiveNav(NavAbout);
        HideAllViews();
        AboutView.Visibility = Visibility.Visible;
    }

    private void SettingsQuick_Click(object sender, RoutedEventArgs e) => NavSettings_Click(sender, e);

    private async void Pair_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            var pairingCode = PairingCode.Text.Trim().ToUpperInvariant();
            if (!System.Text.RegularExpressions.Regex.IsMatch(pairingCode, "^[A-Z0-9]{10}$"))
                throw new InvalidOperationException("Enter the 10-character MATRIX pairing code.");

            var api = new MatrixApiClient();
            var enrollment = await api.PairAsync(pairingCode);
            var host = new Uri(RouterUrl.Text).Host;
            var snapshot = await new RouterClient().ConnectAsync(host, RouterUsername.Text, RouterPassword.Password);
            var config = new ConnectorConfig
            {
                AgentId = enrollment.AgentId,
                EnrollmentToken = enrollment.EnrollmentToken,
                RouterUrl = RouterUrl.Text,
                RouterUsername = RouterUsername.Text,
                RouterPassword = RouterPassword.Password
            };
            new SecureStorage().Save(config);

            api.SetCredentials(enrollment.AgentId, enrollment.EnrollmentToken);
            await api.HeartbeatAsync(new
            {
                agentId = enrollment.AgentId,
                model = snapshot.Model,
                routerosVersion = snapshot.Version,
                cpuUsage = snapshot.CpuLoad,
                memoryUsagePercent = snapshot.TotalMemory is > 0
                    ? (double)(100d * (1d - (snapshot.FreeMemory ?? 0) / (double)snapshot.TotalMemory))
                    : (double?)null,
                uptimeSeconds = 0,
                activeUsers = 0
            });
            await api.SnapshotAsync(new { router = snapshot });

            ConnectionBadge.Text = "Connected";
            ConnectorStatusBadge.Text = "Active";
            SetConnectorStatus("Active", "Paired", true);
            RouterIpText.Text = host;
            RouterVersionText.Text = snapshot.Version ?? "Unknown";
            RouterStatusText.Text = "Connected";
            RouterStatusBadge.Background = Brushes.SeaGreen;
            LastHeartbeatText.Text = DateTime.Now.ToString("HH:mm");
            RouterManagementStatus.Text = $"Verified {snapshot.Identity ?? host}";
            SettingsStatusText.Text = "A local secure configuration is stored.";
            AddActivity($"Verified RouterOS {snapshot.Version} on {snapshot.Identity ?? host}.");
        }
        catch (Exception exception)
        {
            ConnectionBadge.Text = "Offline";
            ConnectorStatusBadge.Text = "Offline";
            SetConnectorStatus("Offline", "Pairing failed", false);
            RouterStatusText.Text = "Offline";
            RouterStatusBadge.Background = Brushes.IndianRed;
            RouterManagementStatus.Text = exception.Message;
            AddActivity(exception.Message);
        }
    }

    private async void Discover_Click(object sender, RoutedEventArgs e) => await DiscoverAsync();

    private async Task DiscoverAsync()
    {
        try
        {
            var candidates = await new NetworkDiscovery().ScanAsync();
            var rows = candidates.Select(candidate => new
            {
                candidate.Host,
                PortText = string.Join(", ", candidate.Ports),
                candidate.ApiAvailable,
                candidate.RestAvailable,
                Action = candidate.ApiAvailable ? "Register" : "View"
            }).ToList();

            DiscoveryGrid.ItemsSource = rows;
            DiscoveryGridFull.ItemsSource = rows;
            var apiCount = candidates.Count(candidate => candidate.ApiAvailable);
            RouterCountText.Text = candidates.Count.ToString();
            var offlineCount = candidates.Count - apiCount;
            OfflineCountText.Text = offlineCount.ToString();
            OnlineCountText.Text = apiCount.ToString();
            OnlinePercentText.Text = candidates.Count == 0 ? "0%" : $"{100 * apiCount / candidates.Count}%";
            OfflinePercentText.Text = candidates.Count == 0 ? "0%" : $"{100 * offlineCount / candidates.Count}%";
            AddActivity($"Discovery completed: {candidates.Count} reachable device(s).");
        }
        catch (Exception exception)
        {
            AddActivity(exception.Message);
        }
    }

    private async void TestConnection_Click(object sender, RoutedEventArgs e)
    {
        var config = new SecureStorage().Load();
        if (config is null)
        {
            RouterManagementStatus.Text = "Pair this connector before testing the router.";
            AddActivity("Router test not started: no local pairing configuration.");
            return;
        }

        try
        {
            var host = new Uri(config.RouterUrl).Host;
            var snapshot = await new RouterClient().ConnectAsync(host, config.RouterUsername, config.RouterPassword);
            RouterIpText.Text = host;
            RouterVersionText.Text = snapshot.Version ?? "Unknown";
            RouterStatusText.Text = "Connected";
            RouterStatusBadge.Background = Brushes.SeaGreen;
            SetConnectorStatus("Active", "Connected", true);
            LastHeartbeatText.Text = DateTime.Now.ToString("HH:mm");
            RouterManagementStatus.Text = $"Connected to {snapshot.Identity ?? host}";
            AddActivity($"Router test succeeded for {snapshot.Identity ?? host}.");
        }
        catch (Exception exception)
        {
            RouterStatusText.Text = "Offline";
            RouterStatusBadge.Background = Brushes.IndianRed;
            SetConnectorStatus("Offline", "Not connected", false);
            RouterManagementStatus.Text = exception.Message;
            AddActivity(exception.Message);
        }
    }

    private async void Sync_Click(object sender, RoutedEventArgs e) => await SyncAsync();

    private async Task SyncAsync()
    {
        var config = new SecureStorage().Load();
        if (config is null)
        {
            SyncStatusText.Text = "Pair this connector before synchronization.";
            AddActivity("Synchronization not started: no local pairing configuration.");
            return;
        }

        try
        {
            var host = new Uri(config.RouterUrl).Host;
            var snapshot = await new RouterClient().ConnectAsync(host, config.RouterUsername, config.RouterPassword);
            var api = new MatrixApiClient();
            api.SetCredentials(config.AgentId, config.EnrollmentToken);
            await api.SnapshotAsync(new { router = snapshot });

            var now = DateTime.Now;
            _lastSyncLabel = now.ToString("HH:mm");
            SyncText.Text = _lastSyncLabel;
            TrayLastSyncText.Text = $"Last sync: {_lastSyncLabel}";
            SyncStatusText.Text = $"Synchronized at {_lastSyncLabel}.";
            AddActivity("Synchronization completed successfully.");
        }
        catch (Exception exception)
        {
            SyncStatusText.Text = exception.Message;
            AddActivity(exception.Message);
        }
    }

    private async Task LoadHotspotsAsync()
    {
        var config = new SecureStorage().Load();
        if (config is null)
        {
            AddActivity("Hotspot data unavailable: no local pairing configuration.");
            return;
        }

        try
        {
            var host = new Uri(config.RouterUrl).Host;
            var rows = await new RouterClient().GetRowsAsync(host, config.RouterUsername, config.RouterPassword, "/ip/hotspot/active/print");
            Dispatcher.Invoke(() =>
            {
                HotspotGrid.ItemsSource = rows;
                HotspotCountText.Text = rows.Count.ToString();
                AddActivity($"Loaded {rows.Count} active hotspot session(s).");
            });
        }
        catch (Exception exception)
        {
            AddActivity(exception.Message);
        }
    }

    private void Hotspot_Click(object sender, RoutedEventArgs e) => _ = LoadHotspotsAsync();

    private async void Restart_Click(object sender, RoutedEventArgs e)
    {
        if (System.Windows.MessageBox.Show("Restart the Windows connector service?", "MATRIX Connector", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;

        var result = await Task.Run(() =>
        {
            var process = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = "sc.exe",
                    Arguments = "stop MatrixRouterConnector",
                    UseShellExecute = false,
                    CreateNoWindow = true
                }
            };
            process.Start();
            process.WaitForExit();

            process = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = "sc.exe",
                    Arguments = "start MatrixRouterConnector",
                    UseShellExecute = false,
                    CreateNoWindow = true
                }
            };
            process.Start();
            process.WaitForExit();
            return process.ExitCode;
        });

        AddActivity(result == 0 ? "Connector service restart completed." : "Connector service restart failed.");
        await LoadServiceStatusAsync();
    }

    private void ClearConfig_Click(object sender, RoutedEventArgs e)
    {
        if (System.Windows.MessageBox.Show("Clear the local secure connector configuration?", "MATRIX Connector", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
        new SecureStorage().Clear();
        SettingsStatusText.Text = "No local secure configuration is stored.";
        SetConnectorStatus("Offline", "Not paired", false);
        ConnectionBadge.Text = "Offline";
        ConnectorStatusBadge.Text = "Offline";
        RouterStatusText.Text = "Offline";
        RouterStatusBadge.Background = Brushes.Gray;
        RouterIpText.Text = "Not paired";
        AddActivity("Local connector configuration cleared.");
        LoadStatus();
    }

    private void AddActivity(string text)
    {
        var entry = $"{DateTime.Now:MMM d, HH:mm}  {text}";
        _activities.Insert(0, entry);
        if (_activities.Count > 100) _activities.RemoveAt(_activities.Count - 1);

        Dispatcher.Invoke(() =>
        {
            ActivityRows.Children.Clear();
            foreach (var activity in _activities.Take(5))
                ActivityRows.Children.Add(new TextBlock { Text = activity, FontSize = 11, Margin = new Thickness(0, 4, 0, 4) });
            RefreshFullActivities();
        });
    }

    private void RefreshFullActivities()
    {
        FullActivityRows.Children.Clear();
        if (_activities.Count == 0)
        {
            FullActivityRows.Children.Add(new TextBlock { Text = "No recent activity.", Foreground = Brushes.Gray });
            return;
        }
        foreach (var activity in _activities)
            FullActivityRows.Children.Add(new TextBlock { Text = activity, Margin = new Thickness(0, 4, 0, 4) });
    }

    private void RestoreFromTray()
    {
        Show();
        ShowInTaskbar = true;
        WindowState = WindowState.Normal;
        Activate();
    }

    private void ExitApplication()
    {
        _trayIcon.Visible = false;
        _trayIcon.Dispose();
        System.Windows.Application.Current.Shutdown();
    }

    private void Minimize_Click(object sender, RoutedEventArgs e)
    {
        Hide();
        ShowInTaskbar = false;
    }

    private void WindowMinimize_Click(object sender, RoutedEventArgs e) => WindowState = WindowState.Minimized;

    private void WindowMaximize_Click(object sender, RoutedEventArgs e)
    {
        WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
    }

    private void WindowClose_Click(object sender, RoutedEventArgs e) => ExitApplication();

    private void Window_StateChanged(object? sender, EventArgs e)
    {
        MaximizeButton.Content = WindowState == WindowState.Maximized ? "\uE923" : "\uE922";
        MaximizeButton.FontFamily = new System.Windows.Media.FontFamily("Segoe MDL2 Assets");
    }

    private void Window_SizeChanged(object sender, SizeChangedEventArgs e)
    {
        SidebarColumn.Width = e.NewSize.Width < 1180
            ? new GridLength(72)
            : new GridLength(220);

        if (e.NewSize.Width < 1180)
        {
            SidebarLogo.Height = 42;
            SidebarLogo.Margin = new Thickness(2);
        }
        else
        {
            SidebarLogo.Height = 82;
            SidebarLogo.Margin = new Thickness(0);
        }
        UpdateNavContent(e.NewSize.Width);
    }
}
