using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Text.Json;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Threading;
using MATRIX.Desktop.Services;
using Ellipse = System.Windows.Shapes.Ellipse;

namespace MATRIX.Desktop.Views;

public static class PageFactory
{
    private static readonly LocalDatabase Database = new();
    private static IReadOnlyList<DiscoveredHost> _lastHosts = Array.Empty<DiscoveredHost>();
    private static readonly SolidColorBrush Ink = new(Color.FromRgb(21, 49, 75));
    private static readonly SolidColorBrush Muted = new(Color.FromRgb(101, 121, 139));
    private static readonly Brush Blue = new SolidColorBrush(Color.FromRgb(244, 181, 29));
    private static readonly Brush Green = new SolidColorBrush(Color.FromRgb(8, 185, 108));
    private static RouterOsApiClient? _routerSession;
    private static RouterSnapshot? _routerSnapshot;
    private static CancellationTokenSource? _activeDiscoveryScan;
    private static CancellationTokenSource? _activeTcpPortScan;
    private static DashboardConnectivity? _dashboardConnectivity;
    private static bool _dashboardAlertAcknowledged;
    private static MatrixOwnerAuthClient? _ownerAuthClient;
    private static MatrixConnectorWorker? _connectorWorker;
    private static DateTime? _routerLastConnectedAt;

    private sealed record DashboardTrafficSample(DateTime Timestamp, double DownloadMbps, double UploadMbps);
    private sealed record DashboardConnectivity(string Gateway, LatencySummary? GatewayLatency, string? PublicIp, bool DnsResolved, string DnsResult, DateTime CheckedAt);
    private sealed record DashboardMetric(Border Root, TextBlock Value, TextBlock Detail, Ellipse Indicator);

    public static IReadOnlyList<string> SupportedPages { get; } = new[]
    {
        "Dashboard", "Network Discovery", "Network Map", "Wi-Fi Analyzer", "Connected Devices",
        "MikroTik Management", "Router Configuration", "DHCP & IP Management", "Hotspot Management",
        "Packages & Billing", "Merchant Payments", "Bandwidth Monitoring", "Internet Speed Test",
        "Network Diagnostics", "Security & Firewall", "Network Tools", "Logs & Events",
        "Backup & Restore", "MATRIX Synchronization", "Settings"
    };

    public static void SetTheme(bool dark)
    {
        if (Application.Current?.MainWindow is not { } window) return;
        var resources = window.Resources;
        var background = dark ? Color.FromRgb(18, 28, 39) : Color.FromRgb(242, 245, 246);
        var surface = dark ? Color.FromRgb(29, 37, 52) : Colors.White;
        var foreground = dark ? Color.FromRgb(232, 237, 246) : Color.FromRgb(21, 49, 75);
        var secondary = dark ? Color.FromRgb(166, 178, 198) : Color.FromRgb(101, 121, 139);
        var separator = dark ? Color.FromRgb(55, 66, 84) : Color.FromRgb(220, 229, 233);
        resources["AppBackground"] = new SolidColorBrush(background);
        resources["SurfaceBackground"] = new SolidColorBrush(surface);
        resources["PrimaryText"] = new SolidColorBrush(foreground);
        resources["SecondaryText"] = new SolidColorBrush(secondary);
        resources["Separator"] = new SolidColorBrush(separator);
        Ink.Color = foreground;
        Muted.Color = secondary;
    }

    public static void SetOwnerAuthClient(MatrixOwnerAuthClient ownerAuthClient) => _ownerAuthClient = ownerAuthClient;

    public static void StartConnectorWorker(MatrixConnectorCredentials credentials)
    {
        var configured = Environment.GetEnvironmentVariable("MATRIX_OWNER_API_BASE_URL");
        var baseUri = new Uri(string.IsNullOrWhiteSpace(configured) ? "https://matrixx.co.ke/" : configured, UriKind.Absolute);
        if (baseUri.Scheme != Uri.UriSchemeHttps) throw new ArgumentException("MATRIX connector API must use HTTPS.");
        _ = _connectorWorker?.DisposeAsync().AsTask();
        _connectorWorker = new MatrixConnectorWorker(baseUri, credentials, cancellationToken => Task.FromResult(GetActiveRouterSession()));
    }

    public static async Task CloseApplicationServicesAsync()
    {
        if (_connectorWorker is not null)
        {
            await _connectorWorker.DisposeAsync();
            _connectorWorker = null;
        }
    }

    public static RouterOsApiClient? GetActiveRouterSession() => _routerSession;

    public static async Task CloseRouterSessionAsync()
    {
        var session = _routerSession;
        _routerSession = null;
        if (session is not null)
            await session.DisposeAsync();
    }

    public static void CancelActiveDiscoveryScan()
    {
        _activeDiscoveryScan?.Cancel();
        _activeTcpPortScan?.Cancel();
    }

    public static FrameworkElement Create(string page) => page switch
    {
        "Dashboard" => Dashboard(),
        "Network Discovery" => Discovery(),
        "Network Map" => NetworkMap(),
        "Wi-Fi Analyzer" => WifiAnalyzer(),
        "Connected Devices" => ConnectedDevices(),
        "MikroTik Management" => RouterWorkflow(page),
        "Router Configuration" => RouterConfiguration(),
        "DHCP & IP Management" => DhcpManagement(),
        "Hotspot Management" => HotspotManagement(),
        "Packages & Billing" => BusinessPackages(page, "Packages are stored per local business. Nothing is published or activated until a verified MATRIX service is configured."),
        "Merchant Payments" => MerchantPayments(),
        "Bandwidth Monitoring" => BandwidthMonitor(),
        "Internet Speed Test" => SpeedTest(),
        "Network Diagnostics" => Diagnostics(),
        "Network Tools" => NetworkTools(),
        "Security & Firewall" => SecurityStatus(),
        "Logs & Events" => Logs(),
        "Backup & Restore" => Backup(),
        "MATRIX Synchronization" => Synchronization(),
        "Settings" => Settings(),
        _ => throw new ArgumentOutOfRangeException(nameof(page), page, "Unknown MATRIX navigation route.")
    };

    private static FrameworkElement Dashboard()
    {
        var root = Root("Dashboard", "Monitor your network infrastructure, connectivity, devices and performance.");
        root.Loaded += (_, _) =>
        {
            if (Application.Current?.MainWindow?.FindName("MainContentScroll") is ScrollViewer scroll)
                scroll.Dispatcher.BeginInvoke(System.Windows.Threading.DispatcherPriority.Loaded, new Action(scroll.ScrollToTop));
        };
        var interfaces = NetworkServices.GetInterfaces()
            .OrderByDescending(item => item.Status == "Up" && item.Gateway != "—")
            .ThenByDescending(item => item.Status == "Up")
            .ToArray();
        var activeAdapters = interfaces.Where(item => item.Status == "Up").ToArray();
        var primary = activeAdapters.FirstOrDefault();
        var observations = Database.GetDeviceObservations();
        var events = Database.GetEvents(8);
        RouterConnectionProfile? savedRouter = null;
        string? savedRouterError = null;
        try { savedRouter = new RouterProfileStore().Load(); }
        catch (Exception exception) { savedRouterError = exception.Message; }

        root.Children.Add(DashboardBanner(interfaces.Length, activeAdapters.Length));
        root.Children.Add(BuildDashboardIntroduction(primary));

        var summary = new UniformGrid { Columns = 3, Margin = new Thickness(-4, 0, -4, 12) };
        var gateway = primary?.Gateway ?? "—";
        var gatewayReachable = _dashboardConnectivity?.GatewayLatency is { Received: > 0 };
        var internetStatus = _dashboardConnectivity is null ? "Unknown" : _dashboardConnectivity.PublicIp is null ? "Offline" : "Online";
        var recentResponders = _lastHosts.Count(host => host.Status is "Online" or "ARP response");
        var newlySeen = observations.Count(device => device.FirstSeen >= DateTime.Now.AddHours(-24));
        var connectedRouter = _routerSession is not null && _routerSnapshot is not null;
        var savedRouterCount = savedRouter is null && savedRouterError is null ? 0 : savedRouter is null ? -1 : 1;
        var savedRouterCountDetail = savedRouterError ?? $"{(connectedRouter ? 1 : 0)} connected live session · {Math.Max(0, savedRouterCount - (savedRouter is not null && connectedRouter ? 1 : 0))} saved disconnected";
        var health = GetDashboardHealth(_dashboardConnectivity);
        var networkCard = DashboardMetricCard("NETWORK STATUS", primary is null ? "Disconnected" : "Connected", primary is null ? "No active Windows adapter" : $"{primary.Name} · {primary.Type} · {primary.Address}", "#18866B", "", "Network Diagnostics");
        var internetCard = DashboardMetricCard("INTERNET STATUS", internetStatus, _dashboardConnectivity is null ? "Run Test Connection" : $"Gateway {(gatewayReachable ? "replied" : "did not reply")} · checked {_dashboardConnectivity.CheckedAt:t}", internetStatus == "Online" ? "#18866B" : internetStatus == "Offline" ? "#BF4B46" : "#D79A10", "", "Network Diagnostics");
        var adapterCard = DashboardMetricCard("ACTIVE ADAPTERS", activeAdapters.Length.ToString(), primary is null ? "No active adapter" : $"Primary: {primary.Name} · {primary.Speed}", "#1477A5", "", null);
        var deviceCard = DashboardMetricCard("DISCOVERED DEVICES", observations.Count.ToString(), $"{recentResponders} responded in latest scan · {newlySeen} first seen in 24h", "#0C6762", "", "Connected Devices");
        var routerCard = DashboardMetricCard("REGISTERED ROUTERS", savedRouterCount < 0 ? "Unavailable" : savedRouterCount.ToString(), savedRouterCountDetail, connectedRouter ? "#18866B" : "#D79A10", "", "MikroTik Management");
        var healthCard = DashboardMetricCard("NETWORK HEALTH", health.Label, health.Detail, health.Color, "", "Network Diagnostics");
        summary.Children.Add(networkCard.Root);
        summary.Children.Add(internetCard.Root);
        summary.Children.Add(adapterCard.Root);
        summary.Children.Add(deviceCard.Root);
        summary.Children.Add(routerCard.Root);
        summary.Children.Add(healthCard.Root);
        summary.SizeChanged += (_, args) => summary.Columns = args.NewSize.Width >= 780 ? 6 : args.NewSize.Width >= 500 ? 3 : args.NewSize.Width >= 360 ? 2 : 1;
        root.Children.Add(summary);

        AddDashboardSection(root, "NETWORK PERFORMANCE", "Measurements from this Windows computer. Device-level traffic requires router-provided counters.");
        var liveRates = new Dictionary<string, (double Download, double Upload)>(StringComparer.OrdinalIgnoreCase);
        DataGrid? adapterTable = null;
        var alertsContent = new StackPanel();
        Button alertAcknowledgedButton = new();
        alertAcknowledgedButton = DashboardActionButton("Acknowledge measured alerts", false, (_, _) =>
        {
            _dashboardAlertAcknowledged = true;
            RefreshDashboardAlerts(alertsContent, alertAcknowledgedButton);
        });
        var trafficCard = BuildDashboardTrafficCard(activeAdapters, liveRates, () => RefreshAdapterThroughput(adapterTable, interfaces, liveRates));
        var connectivityCard = BuildDashboardConnectivityCard(primary, internetCard, healthCard, () => RefreshDashboardAlerts(alertsContent, alertAcknowledgedButton));
        var performanceGrid = ResponsiveDashboardPair(trafficCard, connectivityCard, 1.85, 1, 700);
        root.Children.Add(performanceGrid);

        AddDashboardSection(root, "NETWORK INFRASTRUCTURE", "Adapter configuration and devices observed by the latest explicit discovery scan.");
        var adaptersPanel = DashboardCard("Network adapters");
        adapterTable = MakeGrid(new[] { "Adapter", "Type", "State", "IPv4", "Gateway", "Link speed", "Current throughput" });
        foreach (var item in interfaces)
        {
            var rate = liveRates.GetValueOrDefault(item.Name);
            adapterTable.Items.Add(new object[] { item.Name, item.Type, item.Status, item.Address, item.Gateway, item.Speed, rate == default ? "—" : $"↓ {rate.Download:0.000} · ↑ {rate.Upload:0.000} Mbps" });
        }
        var adapterDetail = Text(primary is null ? "No active adapter. Disconnected interfaces remain visible in the table." : DescribeAdapter(primary));
        adapterTable.SelectionChanged += (_, _) =>
        {
            if (adapterTable.SelectedItem is object[] row)
                adapterDetail.Text = DescribeAdapter(interfaces.First(item => item.Name == row[0]?.ToString()));
        };
        adapterTable.MouseDoubleClick += (_, _) =>
        {
            if (adapterTable.SelectedItem is object[] row && interfaces.FirstOrDefault(item => item.Name == row[0]?.ToString()) is { } item)
                ShowDashboardDetails($"Adapter · {item.Name}", DescribeAdapter(item));
        };
        adaptersPanel.Children.Add(adapterTable);
        adaptersPanel.Children.Add(adapterDetail);
        adaptersPanel.Children.Add(new WrapPanel
        {
            Children =
            {
                DashboardActionButton("Refresh adapters", false, (_, _) => NavigateDashboard()),
                DashboardActionButton("Windows adapter settings", false, (_, _) => OpenWindowsNetworkSettings())
            }
        });

        var devicesPanel = DashboardCard("Network devices · latest scan");
        var devicesTable = MakeGrid(new[] { "Device", "IP address", "Type", "Status", "Latency" });
        foreach (var host in _lastHosts.Take(8))
            devicesTable.Items.Add(new object[] { string.IsNullOrWhiteSpace(host.Hostname) ? "Unresolved" : host.Hostname, host.Address, "Unknown", host.Status, host.LatencyMs is null ? "—" : $"{host.LatencyMs} ms" });
        var deviceDetail = Text(_lastHosts.Count == 0 ? "No discovery scan has been run. Devices are never registered automatically." : "Select a device to inspect the information observed during the latest scan.");
        devicesTable.SelectionChanged += (_, _) =>
        {
            if (devicesTable.SelectedItem is object[] row && IPAddress.TryParse(row[1]?.ToString(), out var address))
            {
                var host = _lastHosts.FirstOrDefault(candidate => candidate.Address == address.ToString());
                if (host is not null) deviceDetail.Text = $"{host.Address} · MAC {(host.MacAddress is "" ? "not in ARP cache" : host.MacAddress)} · hostname {(host.Hostname is "" ? "unresolved" : host.Hostname)} · {host.Status}. Device type is not inferred.";
            }
        };
        devicesTable.MouseDoubleClick += (_, _) =>
        {
            if (devicesTable.SelectedItem is object[] row && IPAddress.TryParse(row[1]?.ToString(), out var address) && _lastHosts.FirstOrDefault(host => host.Address == address.ToString()) is { } host)
                ShowDashboardDetails($"Discovered device · {host.Address}", $"Hostname: {host.Hostname}\nMAC: {host.MacAddress}\nResponse: {host.Status}\nLatency: {(host.LatencyMs is null ? "not measured" : $"{host.LatencyMs} ms")}\nIdentification confidence: observed address/response only.");
        };
        if (_lastHosts.Count == 0) devicesPanel.Children.Add(BuildDashboardEmptyState("No discovered devices yet", "Run a local scan to populate this preview."));
        else devicesPanel.Children.Add(devicesTable);
        devicesPanel.Children.Add(deviceDetail);
        devicesPanel.Children.Add(new WrapPanel
        {
            Children =
            {
                DashboardActionButton("View all devices", false, (_, _) => NavigateDashboardTo("Connected Devices")),
                DashboardActionButton("Discover network", true, (_, _) => NavigateDashboardTo("Network Discovery")),
                DashboardActionButton("Refresh", false, (_, _) => NavigateDashboard())
            }
        });
        root.Children.Add(ResponsiveDashboardPair(adaptersPanel, devicesPanel, 1.35, 1, 700));

        AddDashboardSection(root, "ROUTER INFRASTRUCTURE", "Saved profiles are not connected routers. Live values are shown only for an authenticated RouterOS session.");
        var routerPanel = DashboardCard("Router monitoring");
        var routerTable = MakeGrid(new[] { "Router", "IP address", "Model", "RouterOS", "Connection", "Last connected", "CPU", "Memory", "Uptime" });
        if (savedRouter is not null || connectedRouter)
            routerTable.Items.Add(new object[]
            {
            _routerSnapshot?.Identity ?? savedRouter?.Address ?? "RouterOS session",
            savedRouter?.Address ?? "Unsaved connection",
                "Not reported",
                _routerSnapshot?.Version ?? "—",
                connectedRouter ? "Connected" : "Disconnected",
                connectedRouter ? _routerLastConnectedAt?.ToString("g") ?? "Current session" : "—",
                connectedRouter ? $"{_routerSnapshot!.CpuLoad}%" : "—",
                connectedRouter ? _routerSnapshot!.FreeMemory : "—",
                connectedRouter ? _routerSnapshot!.Uptime : "—"
            });
        var routerEmpty = Text(savedRouterError is not null ? $"Saved router profile could not be read: {savedRouterError}" : connectedRouter ? "Authenticated RouterOS data is shown above." : "No MikroTik router currently connected.");
        if (!connectedRouter) routerPanel.Children.Add(BuildDashboardEmptyState("No MikroTik router currently connected", routerEmpty.Text));
        else routerPanel.Children.Add(routerTable);
        var routerDetails = Text(connectedRouter ? $"{_routerSnapshot!.Interfaces.Count} interfaces returned by RouterOS. Interface status is queried on the Router Management page." : savedRouter is null ? "General networking remains available without router hardware." : $"Saved profile: {savedRouter.Address}. It is not currently authenticated.");
        routerPanel.Children.Add(routerDetails);
        routerPanel.Children.Add(new WrapPanel
        {
            Children =
            {
                DashboardActionButton(connectedRouter ? "Disconnect" : "Connect Router", connectedRouter, async (_, _) =>
                {
                    if (connectedRouter)
                    {
                        await CloseRouterSessionAsync();
                        _routerSnapshot = null;
                        NavigateDashboard();
                    }
                    else NavigateDashboardTo("MikroTik Management");
                }),
                DashboardActionButton("Open Management", false, (_, _) => NavigateDashboardTo("MikroTik Management")),
                DashboardActionButton("View Details", false, (_, _) => ShowDashboardDetails("Router status", routerDetails.Text))
            }
        });
        var systemPanel = BuildSystemInformationCard();
        root.Children.Add(ResponsiveDashboardPair(routerPanel, systemPanel, 1.7, 1, 700));

        AddDashboardSection(root, "EVENTS AND ALERTS", "Application events are local audit records. Alerts are created only from measured connectivity checks.");
        var eventPanel = DashboardCard("Recent network events");
        var eventTable = MakeGrid(new[] { "Time", "Event", "Source", "Severity" });
        foreach (var item in events.Take(8))
            eventTable.Items.Add(new object[] { item.OccurredAt.ToString("g"), item.Message, $"Application · {item.Category}", GetDashboardEventSeverity(item.Message) });
        if (events.Count == 0) eventPanel.Children.Add(BuildDashboardEmptyState("No recent events", "Discovery, connection and configuration operations will be recorded here."));
        else
        {
            eventTable.MouseDoubleClick += (_, _) =>
            {
                if (eventTable.SelectedItem is object[] row) ShowDashboardDetails("Application event", $"Time: {row[0]}\nEvent: {row[1]}\nSource: {row[2]}\nSeverity: {row[3]}");
            };
            eventPanel.Children.Add(eventTable);
        }
        eventPanel.Children.Add(DashboardActionButton("View all events", false, (_, _) => NavigateDashboardTo("Logs & Events")));

        var alertsPanel = DashboardCard("Network alerts");
        RefreshDashboardAlerts(alertsContent, alertAcknowledgedButton);
        alertsPanel.Children.Add(alertsContent);
        alertsPanel.Children.Add(alertAcknowledgedButton);
        root.Children.Add(ResponsiveDashboardPair(eventPanel, alertsPanel, 1.2, 1, 700));
        return root;
    }

    private static FrameworkElement BuildDashboardIntroduction(LocalInterface? primary)
    {
        var panel = new Grid { Margin = new Thickness(4, 0, 4, 12) };
        panel.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        panel.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var details = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        details.Children.Add(new TextBlock { Text = primary is null ? "Current connection: disconnected" : $"Current connection: {primary.Name} · {primary.Type}", Foreground = Muted, FontSize = 11, TextWrapping = TextWrapping.Wrap });
        details.Children.Add(new TextBlock { Text = $"Active adapter: {primary?.Name ?? "None"}     Last data refresh: {DateTime.Now:t}", Foreground = Muted, FontSize = 11, Margin = new Thickness(0, 3, 0, 0), TextWrapping = TextWrapping.Wrap });
        panel.Children.Add(details);
        var actions = new WrapPanel { HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Center };
        actions.Children.Add(DashboardActionButton("Refresh", false, (_, _) => NavigateDashboard()));
        actions.Children.Add(DashboardActionButton("Discover Network", true, (_, _) => NavigateDashboardTo("Network Discovery")));
        actions.Children.Add(DashboardActionButton("Run Diagnostics", false, (_, _) => NavigateDashboardTo("Network Diagnostics")));
        actions.Children.Add(DashboardActionButton("Internet Speed Test", false, (_, _) => NavigateDashboardTo("Internet Speed Test")));
        Grid.SetColumn(actions, 1);
        panel.Children.Add(actions);
        panel.SizeChanged += (_, args) =>
        {
            if (args.NewSize.Width < 760)
            {
                panel.ColumnDefinitions[1].Width = new GridLength(1, GridUnitType.Star);
                Grid.SetColumn(actions, 0);
                Grid.SetRow(actions, 1);
                panel.RowDefinitions.Clear();
                panel.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                panel.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
            }
            else
            {
                panel.RowDefinitions.Clear();
                panel.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
                panel.ColumnDefinitions[1].Width = GridLength.Auto;
                Grid.SetColumn(actions, 1);
                Grid.SetRow(actions, 0);
            }
        };
        return panel;
    }

    private static DashboardMetric DashboardMetricCard(string label, string value, string detail, string color, string glyph, string? route)
    {
        var valueText = new TextBlock { Text = value, FontSize = 21, FontWeight = FontWeights.Bold, Foreground = Ink, TextWrapping = TextWrapping.Wrap };
        var detailText = new TextBlock { Text = detail, FontSize = 10, Foreground = Muted, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 4, 0, 0) };
        var indicator = new Ellipse { Width = 8, Height = 8, Fill = new SolidColorBrush((Color)ColorConverter.ConvertFromString(color)!), VerticalAlignment = VerticalAlignment.Center };
        var content = new StackPanel();
        var top = new DockPanel { LastChildFill = true, Margin = new Thickness(0, 0, 0, 8) };
        top.Children.Add(indicator);
        var icon = new TextBlock { Text = glyph, FontFamily = new FontFamily("Segoe MDL2 Assets"), Foreground = indicator.Fill, FontSize = 14, Margin = new Thickness(8, 0, 0, 0) };
        DockPanel.SetDock(icon, Dock.Right);
        top.Children.Add(icon);
        var labelText = new TextBlock { Text = label, FontSize = 9, FontWeight = FontWeights.SemiBold, Foreground = Muted, VerticalAlignment = VerticalAlignment.Center };
        top.Children.Add(labelText);
        content.Children.Add(top);
        content.Children.Add(valueText);
        content.Children.Add(detailText);
        var border = new Border
        {
            Background = Brushes.White,
            BorderBrush = new SolidColorBrush(Color.FromRgb(224, 232, 235)),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(12),
            Padding = new Thickness(13),
            Margin = new Thickness(4),
            Child = content,
            ToolTip = detail,
            Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 9, ShadowDepth = 1, Opacity = 0.08, Color = Colors.Black }
        };
        if (route is not null)
        {
            border.Cursor = System.Windows.Input.Cursors.Hand;
            border.MouseLeftButtonUp += (_, _) => NavigateDashboardTo(route);
        }
        return new DashboardMetric(border, valueText, detailText, indicator);
    }

    private static FrameworkElement BuildDashboardTrafficCard(IReadOnlyList<LocalInterface> adapters, Dictionary<string, (double Download, double Upload)> liveRates, Action refreshAdapters)
    {
        var card = DashboardCard("Network Traffic");
        if (card.Children.OfType<TextBlock>().FirstOrDefault() is { } trafficTitle)
        {
            trafficTitle.Cursor = System.Windows.Input.Cursors.Hand;
            trafficTitle.ToolTip = "Open Bandwidth Monitoring";
            trafficTitle.MouseLeftButtonUp += (_, _) => NavigateDashboardTo("Bandwidth Monitoring");
        }
        card.Children.Add(Text("Live upload and download activity from Windows adapter byte counters."));
        var controls = new WrapPanel { VerticalAlignment = VerticalAlignment.Center };
        var adapterPicker = new ComboBox { Width = 230, Height = 32, DisplayMemberPath = "Name", ItemsSource = adapters, Margin = new Thickness(0, 3, 10, 5) };
        adapterPicker.SelectedItem = adapters.FirstOrDefault();
        var rangePicker = new ComboBox { Width = 112, Height = 32, Margin = new Thickness(0, 3, 8, 5) };
        foreach (var range in new[] { ("1 minute", 1), ("5 minutes", 5), ("15 minutes", 15), ("1 hour", 60) })
            rangePicker.Items.Add(new ComboBoxItem { Content = range.Item1, Tag = range.Item2 });
        rangePicker.SelectedIndex = 0;
        controls.Children.Add(LabeledInput("Adapter", adapterPicker));
        controls.Children.Add(LabeledInput("Time range", rangePicker));
        card.Children.Add(controls);
        var measure = Text(adapters.Count == 0 ? "No active adapter is available for throughput measurements." : "Collecting the first Windows adapter sample…");
        card.Children.Add(measure);
        var chart = new Canvas { Height = 190, ClipToBounds = true, Background = Brushes.White, Margin = new Thickness(0, 5, 0, 0), ToolTip = new ToolTip() };
        ToolTipService.SetInitialShowDelay(chart, 0);
        ToolTipService.SetShowDuration(chart, 30000);
        card.Children.Add(chart);
        var legend = new WrapPanel { Margin = new Thickness(42, 0, 0, 0) };
        legend.Children.Add(DashboardLegend("Download", Color.FromRgb(211, 153, 12)));
        legend.Children.Add(DashboardLegend("Upload", Color.FromRgb(12, 103, 98)));
        card.Children.Add(legend);
        if (adapters.Count == 0) return card;

        var samples = new List<DashboardTrafficSample>();
        var activeAdapter = adapterPicker.SelectedItem as LocalInterface ?? adapters[0];
        var previous = activeAdapter;
        var sampling = false;
        var needsBaseline = true;
        var previousSampleAt = DateTime.Now;
        var timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        void DrawChart()
        {
            chart.Children.Clear();
            var width = Math.Max(280, chart.ActualWidth);
            var height = Math.Max(150, chart.ActualHeight);
            var left = 54d;
            var right = width - 8;
            var top = 8d;
            var bottom = height - 23;
            var rangeMinutes = (rangePicker.SelectedItem as ComboBoxItem)?.Tag is int minutes ? minutes : 1;
            var since = DateTime.Now.AddMinutes(-rangeMinutes);
            var visible = samples.Where(sample => sample.Timestamp >= since).ToArray();
            var maxRate = visible.SelectMany(sample => new[] { sample.DownloadMbps, sample.UploadMbps }).DefaultIfEmpty(0).Max();
            var scale = Math.Max(1, Math.Ceiling(maxRate / 5d) * 5d);
            var unitLabel = new TextBlock { Text = "Mbps", FontSize = 9, Foreground = Muted };
            Canvas.SetLeft(unitLabel, right - 42);
            Canvas.SetTop(unitLabel, top - 6);
            chart.Children.Add(unitLabel);
            for (var line = 0; line <= 4; line++)
            {
                var y = top + (bottom - top) * line / 4d;
                chart.Children.Add(new System.Windows.Shapes.Line { X1 = left, X2 = right, Y1 = y, Y2 = y, Stroke = new SolidColorBrush(Color.FromRgb(230, 236, 239)), StrokeThickness = 1 });
                var rateLabel = new TextBlock { Text = $"{scale * (4 - line) / 4d:0.#}", FontSize = 9, Foreground = Muted };
                Canvas.SetLeft(rateLabel, 2);
                Canvas.SetTop(rateLabel, y - 7);
                chart.Children.Add(rateLabel);
            }
            var downloadLine = new System.Windows.Shapes.Polyline { Stroke = new SolidColorBrush(Color.FromRgb(211, 153, 12)), StrokeThickness = 2.2, StrokeLineJoin = System.Windows.Media.PenLineJoin.Round, IsHitTestVisible = false };
            var uploadLine = new System.Windows.Shapes.Polyline { Stroke = new SolidColorBrush(Color.FromRgb(12, 103, 98)), StrokeThickness = 2.2, StrokeLineJoin = System.Windows.Media.PenLineJoin.Round, IsHitTestVisible = false };
            Point ToPoint(int index, double value)
            {
                var x = visible.Length <= 1 ? right : left + (right - left) * index / (visible.Length - 1d);
                var y = bottom - Math.Clamp(value / scale, 0, 1) * (bottom - top);
                return new Point(x, y);
            }
            for (var index = 0; index < visible.Length; index++)
            {
                downloadLine.Points.Add(ToPoint(index, visible[index].DownloadMbps));
                uploadLine.Points.Add(ToPoint(index, visible[index].UploadMbps));
            }
            chart.Children.Add(downloadLine);
            chart.Children.Add(uploadLine);
            foreach (var label in new[] { ("-" + rangeMinutes + "m", left), ("-" + (rangeMinutes / 2d).ToString("0.#") + "m", (left + right) / 2), ("now", right - 28) })
            {
                var timeLabel = new TextBlock { Text = label.Item1, FontSize = 9, Foreground = Muted };
                Canvas.SetLeft(timeLabel, label.Item2);
                Canvas.SetTop(timeLabel, bottom + 4);
                chart.Children.Add(timeLabel);
            }
            if (visible.Length == 0)
            {
                var empty = new TextBlock { Text = "Waiting for actual adapter measurements…", Foreground = Muted, FontSize = 11 };
                Canvas.SetLeft(empty, left + 10);
                Canvas.SetTop(empty, top + 8);
                chart.Children.Add(empty);
            }
            chart.ToolTip = visible.Length == 0 ? "No traffic samples collected yet." : $"{activeAdapter.Name}\nLatest: {visible[^1].Timestamp:t}\nDownload: {visible[^1].DownloadMbps:0.000} Mbps\nUpload: {visible[^1].UploadMbps:0.000} Mbps";
        }
        chart.SizeChanged += (_, _) => DrawChart();
        rangePicker.SelectionChanged += (_, _) => DrawChart();
        adapterPicker.SelectionChanged += (_, _) =>
        {
            if (adapterPicker.SelectedItem is not LocalInterface selected) return;
            activeAdapter = selected;
            var current = adapters.FirstOrDefault(item => item.Name == selected.Name) ?? selected;
            previous = current;
            samples.Clear();
            needsBaseline = true;
            liveRates.Remove(selected.Name);
            measure.Text = $"Sampling {selected.Name} · {selected.Type} · link {selected.Speed}. Waiting for the first interval.";
            refreshAdapters();
            DrawChart();
        };
        chart.MouseMove += (_, args) =>
        {
            var visible = samples.Where(sample => sample.Timestamp >= DateTime.Now.AddMinutes(-((rangePicker.SelectedItem as ComboBoxItem)?.Tag is int minutes ? minutes : 1))).ToArray();
            if (visible.Length == 0) return;
            var left = 54d;
            var width = Math.Max(280, chart.ActualWidth) - left - 8;
            var ratio = Math.Clamp((args.GetPosition(chart).X - left) / Math.Max(1, width), 0, 1);
            var sample = visible[(int)Math.Round(ratio * (visible.Length - 1))];
            chart.ToolTip = $"{sample.Timestamp:HH:mm:ss}\nDownload: {sample.DownloadMbps:0.000} Mbps\nUpload: {sample.UploadMbps:0.000} Mbps";
        };
        timer.Tick += async (_, _) =>
        {
            if (sampling) return;
            sampling = true;
            try
            {
                var currentInterfaces = await Task.Run(NetworkServices.GetInterfaces);
                var current = currentInterfaces.FirstOrDefault(item => item.Name == activeAdapter.Name && item.Status == "Up");
                if (current is null)
                {
                    measure.Text = $"{activeAdapter.Name} is no longer active; choose another adapter.";
                    liveRates.Remove(activeAdapter.Name);
                    refreshAdapters();
                    return;
                }
                var now = DateTime.Now;
                if (needsBaseline)
                {
                    previous = current;
                    previousSampleAt = now;
                    needsBaseline = false;
                    measure.Text = $"{activeAdapter.Name} · baseline captured · waiting for the next one-second sample.";
                    DrawChart();
                    return;
                }
                var intervalSeconds = Math.Max(0.001, (now - previousSampleAt).TotalSeconds);
                var download = Math.Max(0, current.ReceivedBytes - previous.ReceivedBytes) * 8d / intervalSeconds / 1_000_000d;
                var upload = Math.Max(0, current.SentBytes - previous.SentBytes) * 8d / intervalSeconds / 1_000_000d;
                previous = current;
                previousSampleAt = now;
                var sample = new DashboardTrafficSample(now, download, upload);
                samples.Add(sample);
                if (samples.Count > 3600) samples.RemoveAt(0);
                liveRates[activeAdapter.Name] = (download, upload);
                measure.Text = $"{activeAdapter.Name} · ↓ {download:0.000} Mbps · ↑ {upload:0.000} Mbps · interval 1 second · updated {sample.Timestamp:t}";
                refreshAdapters();
                DrawChart();
            }
            catch (Exception exception) { measure.Text = $"Adapter measurement failed: {exception.Message}"; }
            finally { sampling = false; }
        };
        card.Loaded += (_, _) => timer.Start();
        card.Unloaded += (_, _) => timer.Stop();
        DrawChart();
        return card;
    }

    private static FrameworkElement BuildDashboardConnectivityCard(LocalInterface? primary, DashboardMetric internetCard, DashboardMetric healthCard, Action refreshAlerts)
    {
        var card = DashboardCard("Internet Connectivity");
        var connectivity = _dashboardConnectivity;
        var gatewayStatus = Text(primary is null || primary.Gateway == "—" ? "Gateway: not configured on an active adapter." : connectivity is null ? $"Gateway: {primary.Gateway} · not tested" : $"Gateway {primary.Gateway}: {(connectivity.GatewayLatency?.Received > 0 ? "ICMP replied" : "no ICMP reply")}");
        var internetStatus = Text(connectivity is null ? "Internet: not tested" : connectivity.PublicIp is null ? "Internet: HTTPS test failed" : $"Internet: HTTPS reachable · public IP {connectivity.PublicIp}");
        var latencyStatus = Text(connectivity?.GatewayLatency is { } latency ? $"Gateway latency: {latency.AverageMs?.ToString() ?? "—"} ms avg · packet loss {latency.PacketLossPercent:0.#}% · jitter {latency.JitterMs?.ToString("0.#") ?? "—"} ms" : "Latency and packet loss: not measured");
        var dnsStatus = Text(connectivity is null ? "DNS: not tested" : $"DNS: {(connectivity.DnsResolved ? "resolved" : "lookup failed")} · {connectivity.DnsResult}");
        var lastCheck = Text(connectivity is null ? "Last connectivity test: never" : $"Last test: {connectivity.CheckedAt:g}");
        card.Children.Add(BuildDashboardStatusRow(gatewayStatus, connectivity?.GatewayLatency is { Received: > 0 } ? "#18866B" : "#D79A10"));
        card.Children.Add(BuildDashboardStatusRow(internetStatus, connectivity is null ? "#9AA8B3" : connectivity.PublicIp is null ? "#BF4B46" : "#18866B"));
        card.Children.Add(BuildDashboardStatusRow(latencyStatus, connectivity?.GatewayLatency is null ? "#9AA8B3" : connectivity.GatewayLatency.PacketLossPercent > 0 ? "#D79A10" : "#18866B"));
        card.Children.Add(BuildDashboardStatusRow(dnsStatus, connectivity is null ? "#9AA8B3" : connectivity.DnsResolved ? "#18866B" : "#D79A10"));
        card.Children.Add(lastCheck);
        var runCheck = DashboardActionButton("Test Connection", true, async (button, args) =>
        {
            button.IsEnabled = false;
            lastCheck.Text = "Testing gateway, DNS and external HTTPS…";
            try
            {
                var gateway = primary?.Gateway ?? "—";
                var pingTask = gateway != "—" && IPAddress.TryParse(gateway, out _)
                    ? MeasureGatewayAsync(gateway)
                    : Task.FromResult<LatencySummary?>(null);
                var publicIpTask = TryGetPublicIpAsync();
                var dnsTask = TryResolveMatrixAsync();
                await Task.WhenAll(pingTask, publicIpTask, dnsTask);
                var dnsAddresses = await dnsTask;
                var result = new DashboardConnectivity(gateway, await pingTask, (await publicIpTask)?.ToString(), dnsAddresses.Count > 0, string.Join(", ", dnsAddresses.Take(2).Select(address => address.ToString())), DateTime.Now);
                _dashboardConnectivity = result;
                _dashboardAlertAcknowledged = false;
                gatewayStatus.Text = gateway == "—" ? "Gateway: not configured on an active adapter." : $"Gateway {gateway}: {(result.GatewayLatency?.Received > 0 ? "ICMP replied" : "no ICMP reply")}";
                internetStatus.Text = result.PublicIp is null ? "Internet: external HTTPS test failed" : $"Internet: HTTPS reachable · public IP {result.PublicIp}";
                latencyStatus.Text = result.GatewayLatency is { } metrics ? $"Gateway latency: {metrics.AverageMs?.ToString() ?? "—"} ms avg · packet loss {metrics.PacketLossPercent:0.#}% · jitter {metrics.JitterMs?.ToString("0.#") ?? "—"} ms" : "Latency and packet loss: not measured (no gateway configured).";
                dnsStatus.Text = $"DNS: {(result.DnsResolved ? "resolved" : "lookup failed")} · {result.DnsResult}";
                lastCheck.Text = $"Last test: {result.CheckedAt:g}";
                var newHealth = GetDashboardHealth(result);
                healthCard.Value.Text = newHealth.Label;
                healthCard.Detail.Text = newHealth.Detail;
                healthCard.Indicator.Fill = new SolidColorBrush((Color)ColorConverter.ConvertFromString(newHealth.Color)!);
                internetCard.Value.Text = result.PublicIp is null ? "Offline" : "Online";
                internetCard.Detail.Text = $"Gateway {(result.GatewayLatency?.Received > 0 ? "replied" : "not confirmed")} · checked {result.CheckedAt:t}";
                internetCard.Indicator.Fill = new SolidColorBrush(result.PublicIp is null ? Color.FromRgb(191, 75, 70) : Color.FromRgb(24, 134, 107));
                refreshAlerts();
            }
            catch (Exception exception)
            {
                lastCheck.Text = $"Connection test failed: {exception.Message}";
            }
            finally { button.IsEnabled = true; }
        });
        card.Children.Add(runCheck);
        return card;
    }

    private static async Task<LatencySummary?> MeasureGatewayAsync(string gateway)
    {
        try { return await LatencyMetrics.MeasureAsync(gateway, 5, 800); }
        catch { return null; }
    }

    private static async Task<IPAddress?> TryGetPublicIpAsync()
    {
        try { return await NetworkServices.GetPublicIpv4Async(); }
        catch { return null; }
    }

    private static async Task<IReadOnlyList<IPAddress>> TryResolveMatrixAsync()
    {
        try { return await NetworkServices.DnsLookupAsync("matrixx.co.ke"); }
        catch { return Array.Empty<IPAddress>(); }
    }

    private static (string Label, string Detail, string Color) GetDashboardHealth(DashboardConnectivity? connectivity)
    {
        if (connectivity is null) return ("Unknown", "Run a connection test for an evidence-based assessment", "#9AA8B3");
        var gatewayOk = connectivity.GatewayLatency is { Received: > 0 };
        var internetOk = connectivity.PublicIp is not null;
        if (!gatewayOk && !internetOk) return ("Critical", "Gateway and external HTTPS checks failed", "#BF4B46");
        if (!gatewayOk || !internetOk || !connectivity.DnsResolved || connectivity.GatewayLatency?.PacketLossPercent > 0 || connectivity.GatewayLatency?.AverageMs > 150)
            return ("Warning", "One or more measured checks need attention", "#D79A10");
        return ("Healthy", $"Gateway, DNS and HTTPS checks passed · {connectivity.GatewayLatency?.AverageMs ?? 0} ms gateway average", "#18866B");
    }

    private static void RefreshDashboardAlerts(StackPanel host, Button acknowledgeButton)
    {
        host.Children.Clear();
        var connectivity = _dashboardConnectivity;
        var failures = new List<string>();
        if (connectivity is not null)
        {
            if (connectivity.GatewayLatency is { Received: 0 }) failures.Add($"Gateway {connectivity.Gateway} did not reply to five ICMP probes.");
            if (connectivity.PublicIp is null) failures.Add("External HTTPS reachability check failed.");
            if (!connectivity.DnsResolved) failures.Add("DNS lookup for matrixx.co.ke failed.");
            if (connectivity.GatewayLatency is { PacketLossPercent: > 0 }) failures.Add($"Gateway packet loss measured at {connectivity.GatewayLatency.PacketLossPercent:0.#}%.");
            if (connectivity.GatewayLatency?.AverageMs > 150) failures.Add($"Gateway average latency is {connectivity.GatewayLatency.AverageMs} ms.");
        }
        if (connectivity is null)
        {
            host.Children.Add(BuildDashboardEmptyState("No active alerts", "Run Test Connection to establish a measured baseline. Monitored-device and router alerts are unavailable until those monitors exist."));
            acknowledgeButton.Visibility = Visibility.Collapsed;
        }
        else if (failures.Count == 0 || _dashboardAlertAcknowledged)
        {
            host.Children.Add(BuildDashboardEmptyState("No active alerts", failures.Count == 0 ? "All checks in the latest connectivity test passed." : "The measured connectivity alert was acknowledged. A new test will refresh alerts."));
            acknowledgeButton.Visibility = Visibility.Collapsed;
        }
        else
        {
            foreach (var failure in failures)
                host.Children.Add(BuildDashboardStatusRow(Text($"{failure}\nSource: connectivity test · {connectivity.CheckedAt:t}"), "#BF4B46"));
            acknowledgeButton.Content = "Acknowledge measured alerts";
            acknowledgeButton.IsEnabled = true;
            acknowledgeButton.Visibility = Visibility.Visible;
        }
    }

    private static FrameworkElement BuildDashboardRouterSection(RouterConnectionProfile? savedRouter, string? savedRouterError)
    {
        var card = Card("Router monitoring");
        var snapshot = _routerSnapshot;
        var connected = _routerSession is not null && snapshot is not null;
        var rows = MakeGrid(new[] { "Router", "IP address", "Model", "RouterOS", "Connection", "Last connected", "CPU", "Memory", "Uptime" });
        if (savedRouter is not null)
            rows.Items.Add(new object[] { snapshot?.Identity ?? savedRouter.Address, savedRouter.Address, "Not reported", snapshot?.Version ?? "—", connected ? "Connected" : "Disconnected", connected ? _routerLastConnectedAt?.ToString("g") ?? "Current session" : "—", connected ? $"{snapshot!.CpuLoad}%" : "—", connected ? snapshot!.FreeMemory : "—", connected ? snapshot!.Uptime : "—" });
        if (savedRouter is null || !connected)
            card.Children.Add(BuildDashboardEmptyState("No MikroTik router currently connected", savedRouterError ?? (savedRouter is null ? "Connect a compatible router to show live router telemetry." : $"Saved profile {savedRouter.Address} is disconnected; no live values are available.")));
        else card.Children.Add(rows);
        card.Children.Add(DashboardActionButton(connected ? "Disconnect" : "Connect Router", connected, async (_, _) =>
        {
            if (connected)
            {
                await CloseRouterSessionAsync();
                _routerSnapshot = null;
                NavigateDashboard();
            }
            else NavigateDashboardTo("MikroTik Management");
        }));
        card.Children.Add(DashboardActionButton("Open Management", false, (_, _) => NavigateDashboardTo("MikroTik Management")));
        return card;
    }

    private static FrameworkElement BuildSystemInformationCard()
    {
        var card = DashboardCard("Windows system information");
        var version = System.Reflection.Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "Unknown";
        card.Children.Add(Text($"Computer: {Environment.MachineName}"));
        card.Children.Add(Text($"Operating system: {Environment.OSVersion.VersionString}"));
        card.Children.Add(Text($"MATRIX Network Connector: {version}"));
        card.Children.Add(Text("Local monitoring data is sourced from Windows, SQLite observations, and authenticated RouterOS sessions only."));
        return card;
    }

    private static FrameworkElement BuildDashboardEmptyState(string title, string description)
    {
        var panel = new Border { Background = new SolidColorBrush(Color.FromRgb(247, 249, 249)), BorderBrush = new SolidColorBrush(Color.FromRgb(230, 236, 238)), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(6), Padding = new Thickness(12), Margin = new Thickness(0, 2, 0, 8) };
        var content = new StackPanel();
        content.Children.Add(new TextBlock { Text = title, FontSize = 12, FontWeight = FontWeights.SemiBold, Foreground = Ink, TextWrapping = TextWrapping.Wrap });
        content.Children.Add(new TextBlock { Text = description, FontSize = 10, Foreground = Muted, Margin = new Thickness(0, 3, 0, 0), TextWrapping = TextWrapping.Wrap });
        panel.Child = content;
        return panel;
    }

    private static CardPanel DashboardCard(string title)
    {
        var card = Card(title);
        card.CornerRadius = new CornerRadius(12);
        card.BorderBrush = new SolidColorBrush(Color.FromRgb(224, 232, 235));
        card.Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 9, ShadowDepth = 1, Opacity = 0.06, Color = Colors.Black };
        return card;
    }

    private static FrameworkElement BuildDashboardStatusRow(TextBlock text, string color)
    {
        var row = new DockPanel { LastChildFill = true, Margin = new Thickness(0, 5, 0, 5) };
        row.Children.Add(new Ellipse { Width = 8, Height = 8, Fill = new SolidColorBrush((Color)ColorConverter.ConvertFromString(color)!), VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(2, 6, 9, 0) });
        row.Children.Add(text);
        return row;
    }

    private static FrameworkElement DashboardLegend(string label, Color color)
    {
        var item = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 18, 0) };
        item.Children.Add(new Ellipse { Width = 8, Height = 8, Fill = new SolidColorBrush(color), Margin = new Thickness(0, 0, 6, 0), VerticalAlignment = VerticalAlignment.Center });
        item.Children.Add(new TextBlock { Text = label, Foreground = Muted, FontSize = 10 });
        return item;
    }

    private static void RefreshAdapterThroughput(DataGrid? table, IReadOnlyList<LocalInterface> interfaces, IReadOnlyDictionary<string, (double Download, double Upload)> liveRates)
    {
        if (table is null) return;
        for (var index = 0; index < interfaces.Count && index < table.Items.Count; index++)
        {
            var adapter = interfaces[index];
            if (table.Items[index] is not object[] row) continue;
            row[6] = liveRates.TryGetValue(adapter.Name, out var rate) ? $"↓ {rate.Download:0.000} · ↑ {rate.Upload:0.000} Mbps" : "—";
        }
        table.Items.Refresh();
    }

    private static string DescribeAdapter(LocalInterface item) => $"Adapter: {item.Name}\nType: {item.Type}\nStatus: {item.Status}\nIPv4: {item.Address}\nDefault gateway: {item.Gateway}\nDHCP server: {item.DhcpServers}\nLink speed: {item.Speed}";

    private static FrameworkElement ResponsiveDashboardPair(FrameworkElement left, FrameworkElement right, double leftWeight, double rightWeight, double breakpoint)
    {
        var grid = new Grid { Margin = new Thickness(-4, 0, -4, 8) };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(leftWeight, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(rightWeight, GridUnitType.Star) });
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        left.Margin = new Thickness(4);
        right.Margin = new Thickness(4);
        Grid.SetColumn(left, 0);
        Grid.SetColumn(right, 1);
        grid.Children.Add(left);
        grid.Children.Add(right);
        grid.SizeChanged += (_, args) =>
        {
            var stacked = args.NewSize.Width < breakpoint;
            grid.ColumnDefinitions[0].Width = new GridLength(stacked ? 1 : leftWeight, GridUnitType.Star);
            grid.ColumnDefinitions[1].Width = new GridLength(stacked ? 0 : rightWeight, GridUnitType.Star);
            Grid.SetRow(right, stacked ? 1 : 0);
            Grid.SetColumn(right, stacked ? 0 : 1);
        };
        return grid;
    }

    private static void AddDashboardSection(Panel root, string title, string description)
    {
        root.Children.Add(new TextBlock { Text = title, FontSize = 10, FontWeight = FontWeights.Bold, Foreground = new SolidColorBrush(Color.FromRgb(13, 89, 91)), Margin = new Thickness(4, 8, 4, 3) });
        root.Children.Add(new TextBlock { Text = description, FontSize = 10, Foreground = Muted, Margin = new Thickness(4, 0, 4, 8), TextWrapping = TextWrapping.Wrap });
    }

    private static Button DashboardActionButton(string label, bool primary, Action<Button, RoutedEventArgs> action)
    {
        var background = primary ? new SolidColorBrush(Color.FromRgb(244, 181, 29)) : Brushes.White;
        var button = new Button
        {
            Content = label,
            Height = 32,
            Padding = new Thickness(10, 3, 10, 3),
            Margin = new Thickness(0, 3, 6, 3),
            Background = background,
            Foreground = new SolidColorBrush(Color.FromRgb(16, 36, 61)),
            BorderBrush = primary ? new SolidColorBrush(Color.FromRgb(244, 181, 29)) : new SolidColorBrush(Color.FromRgb(215, 225, 229)),
            BorderThickness = new Thickness(1),
            FontSize = 10,
            FontWeight = FontWeights.SemiBold,
            Cursor = System.Windows.Input.Cursors.Hand,
            HorizontalAlignment = HorizontalAlignment.Left,
            VerticalAlignment = VerticalAlignment.Center,
            ToolTip = label
        };
        button.Click += (sender, args) => action((Button)sender!, args);
        return button;
    }

    private static void NavigateDashboard() => NavigateDashboardTo("Dashboard");

    private static void NavigateDashboardTo(string page)
    {
        if (Application.Current?.MainWindow is MATRIX.Desktop.MainWindow window)
            window.NavigateFromTool(page);
    }

    private static void OpenWindowsNetworkSettings()
    {
        try { Process.Start(new ProcessStartInfo("ms-settings:network") { UseShellExecute = true }); }
        catch (Exception exception) { MessageBox.Show(exception.Message, "Windows Network Settings", MessageBoxButton.OK, MessageBoxImage.Warning); }
    }

    private static string GetDashboardEventSeverity(string message) =>
        message.Contains("fail", StringComparison.OrdinalIgnoreCase) || message.Contains("error", StringComparison.OrdinalIgnoreCase) ? "Warning" : "Info";

    private static void ShowDashboardDetails(string title, string details)
    {
        var text = new TextBox { Text = details, IsReadOnly = true, TextWrapping = TextWrapping.Wrap, AcceptsReturn = true, BorderThickness = new Thickness(0), Background = Brushes.Transparent, Foreground = Ink, FontSize = 12, Padding = new Thickness(8) };
        var dialog = new Window
        {
            Title = title,
            Width = 440,
            Height = 300,
            MinWidth = 340,
            MinHeight = 220,
            Owner = Application.Current?.MainWindow,
            WindowStartupLocation = WindowStartupLocation.CenterOwner,
            Background = Brushes.White,
            Content = text
        };
        dialog.ShowDialog();
    }

    private static FrameworkElement NetworkActivityChart(LocalInterface? selectedInterface)
    {
        var card = Card("Network activity · live adapter counters");
        var summary = Text(selectedInterface is null ? "Select an active adapter on Dashboard to measure throughput." : $"Sampling {selectedInterface.Name} once per second. Totals represent this Windows adapter, not per-device or router traffic.");
        var chart = new Canvas { Height = 112, ClipToBounds = true, Margin = new Thickness(0, 4, 0, 6), MinWidth = 250 };
        var download = new System.Windows.Shapes.Polyline { Stroke = new SolidColorBrush(Color.FromRgb(244, 181, 29)), StrokeThickness = 2.5, StrokeLineJoin = System.Windows.Media.PenLineJoin.Round, IsHitTestVisible = false };
        var upload = new System.Windows.Shapes.Polyline { Stroke = new SolidColorBrush(Color.FromRgb(20, 119, 165)), StrokeThickness = 2, StrokeLineJoin = System.Windows.Media.PenLineJoin.Round, IsHitTestVisible = false };
        chart.Children.Add(download);
        chart.Children.Add(upload);
        card.Children.Add(summary);
        card.Children.Add(chart);
        card.Children.Add(Text("Download   ·   Upload   ·   up to 60 one-second samples"));
        if (selectedInterface is null) return card;

        var samples = new Queue<(double Download, double Upload)>();
        var previous = selectedInterface;
        void Draw()
        {
            var width = Math.Max(1, chart.ActualWidth);
            var height = Math.Max(1, chart.ActualHeight);
            var maximum = Math.Max(1, samples.SelectMany(sample => new[] { sample.Download, sample.Upload }).DefaultIfEmpty(1).Max());
            PointCollection Points(Func<(double Download, double Upload), double> value) => new(samples.Select((sample, index) => new Point(
                samples.Count == 1 ? width : index * width / (samples.Count - 1),
                height - Math.Clamp(value(sample) / maximum, 0, 1) * (height - 6))).ToArray());
            download.Points = Points(sample => sample.Download);
            upload.Points = Points(sample => sample.Upload);
        }
        chart.SizeChanged += (_, _) => Draw();
        var timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        timer.Tick += (_, _) =>
        {
            var current = NetworkServices.GetInterfaces().FirstOrDefault(item => item.Name == selectedInterface.Name && item.Status == "Up");
            if (current is null)
            {
                summary.Text = $"{selectedInterface.Name} is no longer active; throughput sampling paused.";
                timer.Stop();
                return;
            }
            var down = Math.Max(0, current.ReceivedBytes - previous.ReceivedBytes) * 8d / 1_000_000d;
            var up = Math.Max(0, current.SentBytes - previous.SentBytes) * 8d / 1_000_000d;
            previous = current;
            samples.Enqueue((down, up));
            if (samples.Count > 60) samples.Dequeue();
            summary.Text = $"{current.Name} · Download {down:0.000} Mbps · Upload {up:0.000} Mbps · receive total {FormatBytes(current.ReceivedBytes)} · send total {FormatBytes(current.SentBytes)}";
            Draw();
        };
        card.Loaded += (_, _) => timer.Start();
        card.Unloaded += (_, _) => timer.Stop();
        return card;
    }

    private static FrameworkElement DashboardBanner(int interfaceCount, int activeCount)
    {
        var banner = new Border
        {
            Height = 188,
            CornerRadius = new CornerRadius(8),
            ClipToBounds = true,
            Margin = new Thickness(0, 0, 0, 16),
            Padding = new Thickness(28, 22, 28, 22),
            Background = new LinearGradientBrush
            {
                StartPoint = new Point(0, 0),
                EndPoint = new Point(1, 0),
                GradientStops = new GradientStopCollection
                {
                    new(Color.FromRgb(9, 32, 59), 0),
                    new(Color.FromRgb(18, 71, 107), 0.58),
                    new(Color.FromRgb(12, 100, 94), 1)
                }
            }
        };
        var layout = new Grid();
        layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        layout.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(290) });
        var sweep = new System.Windows.Shapes.Path
        {
            Data = System.Windows.Media.Geometry.Parse("M 0,50 C 120,12 205,12 330,0 L 330,70 L 0,70 Z"),
            Fill = new SolidColorBrush(Color.FromRgb(244, 181, 29)),
            Stretch = System.Windows.Media.Stretch.Fill,
            Width = 330,
            Height = 72,
            HorizontalAlignment = HorizontalAlignment.Right,
            VerticalAlignment = VerticalAlignment.Bottom,
            IsHitTestVisible = false
        };
        layout.Children.Add(sweep);
        var copy = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        copy.Children.Add(new TextBlock { Text = "MATRIX NETWORK CONNECTOR", Foreground = new SolidColorBrush(Color.FromRgb(255, 202, 62)), FontSize = 10, FontWeight = FontWeights.Bold, Margin = new Thickness(0, 0, 0, 7) });
        copy.Children.Add(new TextBlock { Text = "Your network, in view.", Foreground = Brushes.White, FontSize = 25, FontWeight = FontWeights.Bold, TextWrapping = TextWrapping.Wrap });
        copy.Children.Add(new TextBlock { Text = "Inspect this Windows device, discover reachable hosts, and connect a router only when you choose.", Foreground = new SolidColorBrush(Color.FromRgb(221, 234, 241)), FontSize = 12, Margin = new Thickness(0, 5, 0, 12), TextWrapping = TextWrapping.Wrap });
        var actions = new StackPanel { Orientation = Orientation.Horizontal };
        actions.Children.Add(ActionButton("Discover network", (_, _) =>
        {
            if (Application.Current.MainWindow is MATRIX.Desktop.MainWindow window) window.NavigateFromTool("Network Discovery");
        }));
        copy.Children.Add(actions);
        Grid.SetColumn(copy, 0);
        layout.Children.Add(copy);
        var status = new Border
        {
            Background = new SolidColorBrush(Color.FromArgb(105, 5, 28, 48)),
            BorderBrush = new SolidColorBrush(Color.FromArgb(110, 201, 224, 232)),
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(6),
            Padding = new Thickness(17, 15, 17, 15),
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(10, 0, 0, 0)
        };
        var statusContent = new StackPanel();
        statusContent.Children.Add(new TextBlock { Text = "LOCAL WINDOWS STATUS", Foreground = new SolidColorBrush(Color.FromRgb(255, 202, 62)), FontSize = 10, FontWeight = FontWeights.Bold });
        statusContent.Children.Add(new TextBlock { Text = $"{activeCount} of {interfaceCount} network interfaces active", Foreground = Brushes.White, FontSize = 15, FontWeight = FontWeights.SemiBold, Margin = new Thickness(0, 8, 0, 5), TextWrapping = TextWrapping.Wrap });
        statusContent.Children.Add(new TextBlock { Text = "Router metrics appear only after a real RouterOS connection.", Foreground = new SolidColorBrush(Color.FromRgb(221, 234, 241)), FontSize = 11, TextWrapping = TextWrapping.Wrap });
        status.Child = statusContent;
        Grid.SetColumn(status, 1);
        layout.Children.Add(status);
        banner.Child = layout;
        banner.SizeChanged += (_, args) =>
        {
            if (args.NewSize.Width < 720)
            {
                layout.ColumnDefinitions[1].Width = new GridLength(0);
                status.Visibility = Visibility.Collapsed;
                sweep.Visibility = Visibility.Collapsed;
            }
            else
            {
                layout.ColumnDefinitions[1].Width = new GridLength(290);
                status.Visibility = Visibility.Visible;
                sweep.Visibility = Visibility.Visible;
            }
        };
        return banner;
    }

    private static FrameworkElement Discovery()
    {
        var root = Root("Network Discovery", "Scan active local IPv4 networks. Discovery never registers, claims, or configures devices.");
        var card = Card("Local scan");
        var summary = Text("Choose Scan to probe the local subnet. Scans are capped at 254 addresses per interface and can be cancelled by closing the page.");
        card.Children.Add(summary);
        var table = MakeGrid(new[] { "IPv4 address", "Hostname", "MAC address", "Manufacturer", "Device type", "Confidence", "Latency", "Status" });
        table.MinHeight = 250;
        var rangeStart = new TextBox { Text = "192.168.1.1", Width = 160, Height = 32, Padding = new Thickness(8) };
        var rangeEnd = new TextBox { Text = "192.168.1.254", Width = 160, Height = 32, Padding = new Thickness(8) };
        var cancelButton = ActionButton("Cancel scan", (_, _) => CancelActiveDiscoveryScan());
        cancelButton.IsEnabled = false;
        void StartScan(CancellationTokenSource cancellation)
        {
            CancelActiveDiscoveryScan();
            _activeDiscoveryScan = cancellation;
            cancelButton.IsEnabled = true;
        }
        void FinishScan(CancellationTokenSource cancellation)
        {
            if (ReferenceEquals(_activeDiscoveryScan, cancellation)) _activeDiscoveryScan = null;
            cancellation.Dispose();
            cancelButton.IsEnabled = false;
        }
        card.Children.Add(new WrapPanel
        {
            Children =
            {
                LabeledInput("Private range start", rangeStart),
                LabeledInput("Private range end (max 254 addresses, same /24)", rangeEnd),
                ActionButton("Scan configured range", async (button, _) =>
                {
                    button.IsEnabled = false;
                    var cancellation = new CancellationTokenSource();
                    StartScan(cancellation);
                    summary.Text = "Scanning the explicitly configured private IPv4 range…";
                    try
                    {
                        _lastHosts = await NetworkServices.ScanPrivateRangeAsync(rangeStart.Text.Trim(), rangeEnd.Text.Trim(), cancellation.Token);
                        Database.RecordDeviceObservations(_lastHosts);
                        table.Items.Clear();
                        foreach (var host in _lastHosts)
                            table.Items.Add(new[] { host.Address, host.Hostname, host.MacAddress, host.Manufacturer, host.DeviceType, host.IdentificationConfidence, host.LatencyMs is null ? "—" : $"{host.LatencyMs} ms", host.Status });
                        summary.Text = $"Configured scan complete: {_lastHosts.Count} responding host(s). No devices were registered or changed.";
                        Database.AddEvent("Discovery", $"Scanned configured private range {rangeStart.Text.Trim()} to {rangeEnd.Text.Trim()}; found {_lastHosts.Count} hosts.");
                    }
                    catch (OperationCanceledException) { summary.Text = "Range scan cancelled. No devices were registered or changed."; }
                    catch (Exception exception) { summary.Text = $"Range scan failed: {exception.Message}"; }
                    finally { FinishScan(cancellation); button.IsEnabled = true; }
                })
            }
        });
        var cidrRange = new TextBox { Text = "192.168.1.0/24", Width = 190, Height = 32, Padding = new Thickness(8) };
        card.Children.Add(new WrapPanel
        {
            Children =
            {
                LabeledInput("Private subnet / CIDR (maximum 254 hosts)", cidrRange),
                ActionButton("Scan CIDR", async (button, _) =>
                {
                    button.IsEnabled = false;
                    var cancellation = new CancellationTokenSource();
                    StartScan(cancellation);
                    summary.Text = $"Scanning {cidrRange.Text.Trim()}…";
                    try
                    {
                        _lastHosts = await NetworkServices.ScanPrivateCidrAsync(cidrRange.Text.Trim(), cancellation.Token);
                        Database.RecordDeviceObservations(_lastHosts);
                        table.Items.Clear();
                        foreach (var host in _lastHosts)
                            table.Items.Add(new[] { host.Address, host.Hostname, host.MacAddress, host.Manufacturer, host.DeviceType, host.IdentificationConfidence, host.LatencyMs is null ? "—" : $"{host.LatencyMs} ms", host.Status });
                        summary.Text = $"CIDR scan complete: {_lastHosts.Count} responding host(s). No devices were registered or changed.";
                        Database.AddEvent("Discovery", $"Scanned private CIDR {cidrRange.Text.Trim()}; found {_lastHosts.Count} hosts.");
                    }
                    catch (OperationCanceledException) { summary.Text = "CIDR scan cancelled. No devices were registered or changed."; }
                    catch (Exception exception) { summary.Text = $"CIDR scan failed: {exception.Message}"; }
                    finally { FinishScan(cancellation); button.IsEnabled = true; }
                })
            }
        });
        var registerButton = ActionButton("Register selected device", (_, _) =>
        {
            if (table.SelectedIndex < 0 || table.SelectedIndex >= _lastHosts.Count)
            {
                summary.Text = "Select a discovered device first.";
                return;
            }
            var host = _lastHosts[table.SelectedIndex];
            if (Database.RegisterDevice(host))
            {
                Database.AddEvent("Device", $"Explicitly registered discovered device {host.Address}.");
                summary.Text = $"Registered {host.Address}. Discovery did not change or configure the device.";
            }
            else
                summary.Text = $"{host.Address} is already registered.";
        });
        registerButton.IsEnabled = false;
        table.SelectionChanged += (_, _) => registerButton.IsEnabled = table.SelectedIndex >= 0;
        card.Children.Add(table);
        card.Children.Add(registerButton);
        card.Children.Add(cancelButton);
        card.Children.Add(ActionButton("Scan attached subnets", async (button, _) =>
        {
            button.IsEnabled = false;
            var cancellation = new CancellationTokenSource();
            StartScan(cancellation);
            summary.Text = "Scanning attached local subnets… only active hosts are listed.";
            try
            {
                var progress = new Progress<string>(message => summary.Text = message);
                _lastHosts = await NetworkServices.ScanLocalNetworksAsync(cancellation.Token, progress);
                Database.RecordDeviceObservations(_lastHosts);
                table.Items.Clear();
                foreach (var host in _lastHosts)
                    table.Items.Add(new[] { host.Address, host.Hostname, host.MacAddress, host.LatencyMs is null ? "—" : $"{host.LatencyMs} ms", host.Status });
                summary.Text = $"Completed at {DateTime.Now:T}. Found {_lastHosts.Count} responding host(s). Results are discovery only; select and register devices separately.";
                Database.AddEvent("Discovery", $"Scanned local interfaces; found {_lastHosts.Count} responding hosts.");
            }
            catch (OperationCanceledException) { summary.Text = "Network scan cancelled. No devices were registered or changed."; }
            catch (Exception exception) { summary.Text = $"Scan failed: {exception.Message}"; }
            finally { FinishScan(cancellation); button.IsEnabled = true; }
        }));
        root.Children.Add(card);
        return root;
    }

    private static FrameworkElement NetworkMap()
    {
        var root = Root("Network Map", "Topology from the most recent local discovery scan; no inferred links are shown.");
        var card = Card("Observed devices");
        if (_lastHosts.Count == 0)
            card.Children.Add(Text("No scan results yet. Run Network Discovery to populate this view."));
        else
        {
            var table = MakeGrid(new[] { "Address", "Hostname", "MAC", "Response" });
            foreach (var host in _lastHosts)
                table.Items.Add(new[] { host.Address, string.IsNullOrWhiteSpace(host.Hostname) ? "Unresolved" : host.Hostname, string.IsNullOrWhiteSpace(host.MacAddress) ? "Not in ARP cache" : host.MacAddress, host.Status });
            card.Children.Add(table);
        }
        root.Children.Add(card);
        return root;
    }

    private static FrameworkElement WifiAnalyzer()
    {
        var root = Root("Wi-Fi Analyzer", "Nearby networks reported by the Windows WLAN service. Hidden networks and unsupported adapters may not appear.");
        var card = Card("Wireless scan");
        var message = Text("No scan has been run.");
        var table = MakeGrid(new[] { "SSID", "BSSID", "Authentication", "Band", "Radio", "Channel", "Signal" });
        var channelTable = MakeGrid(new[] { "Channel", "Reported SSIDs", "Visible network names" });
        table.MinHeight = 260;
        card.Children.Add(message);
        card.Children.Add(table);
        card.Children.Add(ActionButton("Scan nearby Wi-Fi", async (button, _) =>
        {
            button.IsEnabled = false;
            message.Text = "Requesting a scan from Windows WLAN…";
            try
            {
                var points = await NetworkServices.ScanWifiAsync();
                table.Items.Clear();
                foreach (var point in points)
                    table.Items.Add(new[] { point.Ssid, point.Bssid, point.Authentication, point.Band, point.RadioType, point.Channel?.ToString() ?? "—", point.SignalPercent is null ? "—" : $"{point.SignalPercent}%" });
                channelTable.Items.Clear();
                foreach (var channelGroup in points.Where(point => point.Channel is not null).GroupBy(point => point.Channel!.Value).OrderBy(group => group.Key))
                    channelTable.Items.Add(new[] { channelGroup.Key.ToString(), channelGroup.Count().ToString(), string.Join(", ", channelGroup.Select(point => point.Ssid).Where(ssid => !string.IsNullOrWhiteSpace(ssid)).Distinct()) });
                message.Text = $"Windows reported {points.Count} visible SSID(s) at {DateTime.Now:T}. Channel counts are observed networks, not airtime/congestion measurements.";
                Database.AddEvent("Wi-Fi", $"Scanned nearby Wi-Fi; Windows returned {points.Count} networks.");
            }
            catch (Exception exception) { message.Text = exception.Message; }
            finally { button.IsEnabled = true; }
        }));
        root.Children.Add(card);
        var channelCard = Card("Observed networks by channel");
        channelCard.Children.Add(Text("Counts and names come from the latest Windows WLAN scan; hidden SSIDs and adapter driver limitations may affect results."));
        channelCard.Children.Add(channelTable);
        root.Children.Add(channelCard);
        return root;
    }

    private static FrameworkElement ConnectedDevices()
    {
        var root = Root("Connected Devices", "Hosts detected by your last explicit local scan. Devices are not automatically registered.");
        var card = Card("Discovered hosts");
        var table = MakeGrid(new[] { "IP address", "Name", "MAC address", "Latency", "State" });
        foreach (var host in _lastHosts)
            table.Items.Add(new[] { host.Address, string.IsNullOrWhiteSpace(host.Hostname) ? "—" : host.Hostname, string.IsNullOrWhiteSpace(host.MacAddress) ? "—" : host.MacAddress, host.LatencyMs?.ToString() ?? "—", host.Status });
        card.Children.Add(table);
        if (_lastHosts.Count == 0) card.Children.Add(Text("No discovered hosts yet. Use Network Discovery to scan the attached subnet."));
        var registeredCard = Card("Registered devices");
        var registeredTable = MakeGrid(new[] { "Id", "Name", "Address", "MAC", "Type", "Notes", "Registered" });
        void RefreshRegistered()
        {
            registeredTable.Items.Clear();
            foreach (var device in Database.GetRegisteredDevices())
                registeredTable.Items.Add(new object[] { device.Id, device.Hostname, device.Address, device.MacAddress, device.DeviceType, device.Notes, device.RegisteredAt.ToString("g") });
        }
        RefreshRegistered();
        registeredTable.Columns[0].Visibility = Visibility.Collapsed;
        registeredCard.Children.Add(registeredTable);
        var editName = new TextBox { Width = 190, Height = 34, Padding = new Thickness(8) };
        var editType = new TextBox { Width = 150, Height = 34, Padding = new Thickness(8) };
        var editNotes = new TextBox { Width = 300, Height = 60, Padding = new Thickness(8), AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        var inventoryStatus = Text("Select a registered device to edit its local inventory details.");
        registeredTable.SelectionChanged += (_, _) =>
        {
            if (registeredTable.SelectedItem is not object[] row) return;
            editName.Text = row[1]?.ToString() ?? "";
            editType.Text = row[4]?.ToString() ?? "";
            editNotes.Text = row[5]?.ToString() ?? "";
        };
        registeredCard.Children.Add(new WrapPanel
        {
            Children =
            {
                LabeledInput("Local display name", editName),
                LabeledInput("Device category", editType),
                LabeledInput("Local notes", editNotes)
            }
        });
        registeredCard.Children.Add(inventoryStatus);
        registeredCard.Children.Add(ActionButton("Save inventory details", (_, _) =>
        {
            if (registeredTable.SelectedItem is not object[] row || row[0] is not string id)
            {
                inventoryStatus.Text = "Select a registered device before saving inventory details.";
                return;
            }
            try
            {
                Database.UpdateRegisteredDevice(id, editName.Text, editType.Text, editNotes.Text);
                Database.AddEvent("Device", $"Updated local inventory details for {row[2]}.");
                RefreshRegistered();
                inventoryStatus.Text = "Local device name, category and notes saved.";
            }
            catch (Exception exception)
            {
                inventoryStatus.Text = $"Device details not saved: {exception.Message}";
            }
        }));
        registeredCard.Children.Add(ActionButton("Forget selected registration", (_, _) =>
        {
            if (registeredTable.SelectedItem is not object[] row || row[0] is not string id) return;
            if (MessageBox.Show("Remove this device from the local registered-device list? The device will not be changed.", "Confirm", MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;
            Database.ForgetDevice(id);
            Database.AddEvent("Device", $"Forgot registered device {row[2]}.");
            RefreshRegistered();
        }));
        root.Children.Add(registeredCard);
        var historyCard = Card("Device observation history");
        var historyTable = MakeGrid(new[] { "Address", "Hostname", "MAC", "Last status", "Latency", "First seen", "Last seen", "Scans" });
        foreach (var device in Database.GetDeviceObservations())
            historyTable.Items.Add(new[] { device.Address, device.Hostname, device.MacAddress, device.Status, device.LatencyMs is null ? "—" : $"{device.LatencyMs} ms", device.FirstSeen.ToString("g"), device.LastSeen.ToString("g"), device.SeenCount.ToString() });
        historyCard.Children.Add(historyTable);
        root.Children.Add(historyCard);
        root.Children.Add(card);
        return root;
    }

    private static FrameworkElement DhcpManagement()
    {
        var root = Root("DHCP & IP Management", "Live DHCP data requires an authenticated RouterOS session. Windows adapter addresses are shown separately below.");
        root.Children.Add(RouterTableCard("DHCP servers", new[] { "name", "interface", "address-pool", "lease-time", "disabled" }, session => session.ReadDhcpServersAsync()));
        root.Children.Add(RouterTableCard("Address pools", new[] { "name", "ranges", "next-pool" }, session => session.ReadDhcpPoolsAsync()));
        root.Children.Add(RouterTableCard("DHCP leases", new[] { "address", "mac-address", "host-name", "server", "status", "last-seen" }, session => session.ReadDhcpLeasesAsync()));
        var local = Card("Windows adapter addresses");
        var table = MakeGrid(new[] { "Adapter", "State", "IPv4", "Gateway", "DHCP server", "Link speed" });
        foreach (var item in NetworkServices.GetInterfaces())
            table.Items.Add(new[] { item.Name, item.Status, item.Address, item.Gateway, item.DhcpServers, item.Speed });
        local.Children.Add(table);
        root.Children.Add(local);
        return root;
    }

    private static FrameworkElement RouterConfiguration()
    {
        var root = Root("Router Configuration", "Read-only RouterOS configuration inventory. Configuration writes are exposed only for interface actions with confirmation and verified read-back.");
        root.Children.Add(RouterTableCard("DNS configuration", new[] { "servers", "dynamic-servers", "allow-remote-requests", "cache-size" }, session => session.ReadDnsConfigurationAsync()));
        var dnsEditor = Card("Configure RouterOS DNS servers");
        var dnsServers = new TextBox { Text = "1.1.1.1, 8.8.8.8", Width = 320, Height = 34, Padding = new Thickness(8) };
        var dnsStatus = Text("Changing router DNS settings may affect every client. A protected export is required before applying changes.");
        dnsEditor.Children.Add(LabeledInput("DNS server IP addresses (1-4, comma separated)", dnsServers));
        dnsEditor.Children.Add(ActionButton("Apply DNS servers", async (button, _) =>
        {
            if (_routerSession is null)
            {
                dnsStatus.Text = "Connect to a RouterOS device first.";
                return;
            }
            var parsed = dnsServers.Text.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
                .Select(value => IPAddress.TryParse(value, out var address) ? address : null).ToArray();
            if (parsed.Length is < 1 or > 4 || parsed.Any(address => address is null))
            {
                dnsStatus.Text = "Enter between one and four valid IP addresses.";
                return;
            }
            if (MessageBox.Show($"Set DNS servers to {string.Join(", ", parsed.Select(address => address!.ToString()))}? This can affect all router clients.", "Confirm router configuration", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            button.IsEnabled = false;
            dnsStatus.Text = "Creating a protected pre-change export, applying DNS servers, and verifying router read-back…";
            try
            {
                var service = new RouterConfigurationService(_routerSession, new ProtectedRouterBackupStore(), "RouterOS");
                var actual = await service.SetDnsServersAsync(_routerSession, parsed.Select(address => address!).ToArray());
                Database.AddEvent("RouterOS configuration", $"DNS servers verified after configuration: {actual}.");
                dnsStatus.Text = $"Router read-back verified DNS servers: {actual}";
            }
            catch (Exception exception) { dnsStatus.Text = $"DNS configuration was not verified: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        dnsEditor.Children.Add(dnsStatus);
        root.Children.Add(dnsEditor);
        root.Children.Add(RouterTableCard("Routes", new[] { "dst-address", "gateway", "distance", "routing-table", "active", "disabled" }, session => session.ReadRoutesAsync()));
        root.Children.Add(RouterTableCard("DHCP servers", new[] { "name", "interface", "address-pool", "lease-time", "disabled" }, session => session.ReadDhcpServersAsync()));
        root.Children.Add(RouterTableCard("Simple queues", new[] { "name", "target", "max-limit", "disabled" }, session => session.ReadSimpleQueuesAsync()));
        root.Children.Add(RouterTableCard("Queue trees", new[] { "name", "parent", "packet-mark", "max-limit", "priority", "disabled" }, session => session.ReadQueueTreesAsync()));
        root.Children.Add(RouterTableCard("Queue types", new[] { "name", "kind", "pcq-rate", "pcq-classifier" }, session => session.ReadQueueTypesAsync()));
        root.Children.Add(RouterTableCard("Bridges", new[] { "name", "vlan-filtering", "running", "disabled" }, session => session.ReadBridgesAsync()));
        root.Children.Add(RouterTableCard("Bridge ports", new[] { "interface", "bridge", "pvid", "edge", "tagged", "disabled" }, session => session.ReadBridgePortsAsync()));
        root.Children.Add(RouterTableCard("Bridge VLANs", new[] { "bridge", "vlan-ids", "tagged", "untagged", "disabled" }, session => session.ReadBridgeVlansAsync()));
        root.Children.Add(RouterTableCard("VLAN interfaces", new[] { "name", "interface", "vlan-id", "running", "disabled" }, session => session.ReadVlanInterfacesAsync()));
        root.Children.Add(RouterTableCard("Wireless interfaces", new[] { "name", "ssid", "frequency", "band", "mode", "running", "disabled" }, session => session.ReadWirelessInterfacesAsync()));
        root.Children.Add(RouterTableCard("Wireless stations", new[] { "interface", "mac-address", "signal-strength", "tx-ccq", "uptime" }, session => session.ReadWirelessStationsAsync()));
        return root;
    }

    private static FrameworkElement HotspotManagement()
    {
        var root = Root("Hotspot Management", "Manage hotspot users and active sessions on the authenticated MikroTik. Persistent changes are backed up, sent to RouterOS, and verified by read-back.");
        var usersCard = Card("RouterOS hotspot users");
        var usersTable = MakeGrid(new[] { "RouterOS ID", "Username", "Profile", "Limit uptime", "Disabled", "Comment" });
        usersTable.Columns[0].Visibility = Visibility.Collapsed;
        var usersStatus = Text(_routerSession is null ? "Connect and authenticate to a MikroTik to manage hotspot users." : "User list not refreshed.");
        async Task RefreshUsersAsync()
        {
            usersTable.Items.Clear();
            if (_routerSession is null) { usersStatus.Text = "No authenticated MikroTik session."; return; }
            try
            {
                foreach (var user in await _routerSession.ReadHotspotUsersAsync())
                    usersTable.Items.Add(new object[] { user.GetValueOrDefault(".id", ""), user.GetValueOrDefault("name", ""), user.GetValueOrDefault("profile", ""), user.GetValueOrDefault("limit-uptime", ""), user.GetValueOrDefault("disabled", "false"), user.GetValueOrDefault("comment", "") });
                usersStatus.Text = $"RouterOS returned {usersTable.Items.Count} hotspot user(s).";
            }
            catch (Exception exception) { usersStatus.Text = $"Could not read hotspot users: {exception.Message}"; }
        }
        usersCard.Children.Add(usersStatus);
        usersCard.Children.Add(usersTable);

        var username = new TextBox { Width = 180, Height = 34, Padding = new Thickness(8) };
        var password = new PasswordBox { Width = 180, Height = 34, Padding = new Thickness(8) };
        var profile = new TextBox { Text = "default", Width = 160, Height = 34, Padding = new Thickness(8) };
        var comment = new TextBox { Width = 220, Height = 34, Padding = new Thickness(8) };
        var createFields = new WrapPanel();
        createFields.Children.Add(LabeledInput("New username", username));
        createFields.Children.Add(LabeledInput("RouterOS password", password));
        createFields.Children.Add(LabeledInput("Existing profile", profile));
        createFields.Children.Add(LabeledInput("Comment", comment));
        usersCard.Children.Add(createFields);
        usersCard.Children.Add(new WrapPanel
        {
            Children =
            {
                ActionButton("Create hotspot user", async (button, _) =>
                {
                    if (_routerSession is null) { usersStatus.Text = "Connect and authenticate to a MikroTik first."; return; }
                    if (MessageBox.Show($"Create RouterOS hotspot user '{username.Text.Trim()}' on the connected router?", "Confirm hotspot user creation", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    button.IsEnabled = false;
                    try
                    {
                        var export = await _routerSession.ExportConfigurationAsync();
                        var backup = await new ProtectedRouterBackupStore().SaveProtectedExportAsync(_routerSnapshot?.Identity ?? "connected-router", export);
                        var created = await _routerSession.AddHotspotUserAsync(username.Text.Trim(), password.Password, profile.Text.Trim(), comment.Text.Trim());
                        Database.AddEvent("RouterOS hotspot", $"Created and verified hotspot user '{created.GetValueOrDefault("name", username.Text.Trim())}'. Protected pre-change export: {Path.GetFileName(backup)}.");
                        password.Clear();
                        usersStatus.Text = $"RouterOS verified hotspot user '{created.GetValueOrDefault("name", username.Text.Trim())}'.";
                        await RefreshUsersAsync();
                    }
                    catch (Exception exception) { usersStatus.Text = $"Hotspot user was not verified: {exception.Message}"; }
                    finally { button.IsEnabled = true; }
                }),
                ActionButton("Refresh users", async (_, _) => await RefreshUsersAsync()),
                ActionButton("Enable/disable selected", async (button, _) =>
                {
                    if (_routerSession is null || usersTable.SelectedItem is not object[] row || string.IsNullOrWhiteSpace(row[0]?.ToString())) { usersStatus.Text = "Select a RouterOS user while connected."; return; }
                    var enabling = string.Equals(row[4]?.ToString(), "true", StringComparison.OrdinalIgnoreCase);
                    if (MessageBox.Show($"{(enabling ? "Enable" : "Disable")} hotspot user '{row[1]}' on RouterOS?", "Confirm hotspot change", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    button.IsEnabled = false;
                    try
                    {
                        var export = await _routerSession.ExportConfigurationAsync();
                        var backup = await new ProtectedRouterBackupStore().SaveProtectedExportAsync(_routerSnapshot?.Identity ?? "connected-router", export);
                        var updated = await _routerSession.SetHotspotUserEnabledAsync(row[0]!.ToString()!, enabling);
                        Database.AddEvent("RouterOS hotspot", $"Verified hotspot user '{updated.GetValueOrDefault("name", "unknown")}' {(enabling ? "enabled" : "disabled")}. Protected pre-change export: {Path.GetFileName(backup)}.");
                        await RefreshUsersAsync();
                    }
                    catch (Exception exception) { usersStatus.Text = $"RouterOS did not verify the user change: {exception.Message}"; }
                    finally { button.IsEnabled = true; }
                })
            }
        });
        root.Children.Add(usersCard);

        var voucherCard = Card("Customers and voucher provisioning");
        var voucherBusiness = new ComboBox { Width = 240, Height = 34, DisplayMemberPath = "Name", ItemsSource = Database.GetBusinesses(), Margin = new Thickness(0, 4, 8, 8) };
        if (voucherBusiness.Items.Count > 0) voucherBusiness.SelectedIndex = 0;
        var voucherPackage = new ComboBox { Width = 220, Height = 34, DisplayMemberPath = "Name", Margin = new Thickness(0, 4, 8, 8) };
        var customerName = new TextBox { Width = 180, Height = 34, Padding = new Thickness(8), Margin = new Thickness(0, 4, 8, 8) };
        var customerPhone = new TextBox { Width = 180, Height = 34, Padding = new Thickness(8), Margin = new Thickness(0, 4, 8, 8) };
        var customerEmail = new TextBox { Width = 220, Height = 34, Padding = new Thickness(8), Margin = new Thickness(0, 4, 8, 8) };
        var voucherStatus = Text("Generate vouchers only for an active local package.");
        var voucherTable = MakeGrid(new[] { "Voucher ID", "Code", "Username", "Password", "Package ID", "Customer", "Status", "Expires" });
        voucherTable.Columns[0].Visibility = Visibility.Collapsed;

        void RefreshVoucherPackages()
        {
            if (voucherBusiness.SelectedItem is not LocalBusiness selectedBusiness) { voucherPackage.ItemsSource = null; return; }
            voucherPackage.ItemsSource = Database.GetBusinessPackages(selectedBusiness.Id).Where(package => package.IsActive).ToArray();
            if (voucherPackage.Items.Count > 0) voucherPackage.SelectedIndex = 0;
        }

        void RefreshVouchers()
        {
            voucherTable.Items.Clear();
            if (voucherBusiness.SelectedItem is not LocalBusiness selectedBusiness) return;
            foreach (var voucher in Database.GetVouchers(selectedBusiness.Id))
                voucherTable.Items.Add(new object[] { voucher.Id, voucher.Code, voucher.Username, voucher.Password, voucher.PackageId, voucher.CustomerId ?? "Unassigned", voucher.Status, voucher.ExpiresAt.ToString("g") });
        }

        voucherBusiness.SelectionChanged += (_, _) => { RefreshVoucherPackages(); RefreshVouchers(); };
        voucherCard.Children.Add(new WrapPanel
        {
            Children =
            {
                LabeledInput("Business", voucherBusiness),
                LabeledInput("Active package", voucherPackage),
                LabeledInput("Customer name", customerName),
                LabeledInput("Phone", customerPhone),
                LabeledInput("Email (optional)", customerEmail)
            }
        });
        voucherCard.Children.Add(voucherStatus);
        voucherCard.Children.Add(voucherTable);
        voucherCard.Children.Add(new WrapPanel
        {
            Children =
            {
                ActionButton("Save customer", (_, _) =>
                {
                    if (voucherBusiness.SelectedItem is not LocalBusiness selectedBusiness) { voucherStatus.Text = "Select a business first."; return; }
                    try
                    {
                        var customer = Database.SaveCustomer(selectedBusiness.Id, customerName.Text, customerPhone.Text, customerEmail.Text, voucherPackage.SelectedItem is BusinessPackage package ? package.RouterAddress : null);
                        Database.AddEvent("Customer", $"Saved customer '{customer.Name}' for business '{selectedBusiness.Name}'.");
                        voucherStatus.Text = $"Customer saved: {customer.Name} · {customer.Phone}";
                    }
                    catch (Exception exception) { voucherStatus.Text = $"Customer not saved: {exception.Message}"; }
                }),
                ActionButton("Generate voucher", (_, _) =>
                {
                    if (voucherBusiness.SelectedItem is not LocalBusiness selectedBusiness || voucherPackage.SelectedItem is not BusinessPackage selectedPackage) { voucherStatus.Text = "Select a business and active package first."; return; }
                    try
                    {
                        CustomerRecord? customer = null;
                        if (!string.IsNullOrWhiteSpace(customerName.Text) || !string.IsNullOrWhiteSpace(customerPhone.Text))
                            customer = Database.SaveCustomer(selectedBusiness.Id, customerName.Text, customerPhone.Text, customerEmail.Text, selectedPackage.RouterAddress);
                        var voucher = Database.GenerateVoucher(selectedBusiness.Id, selectedPackage.Id, customer?.Id);
                        Database.AddEvent("Voucher", $"Generated voucher '{voucher.Code}' for package '{selectedPackage.Name}'.");
                        voucherStatus.Text = $"Voucher generated locally: {voucher.Code} · username {voucher.Username} · expires {voucher.ExpiresAt:g}. RouterOS access is not yet provisioned.";
                        RefreshVouchers();
                    }
                    catch (Exception exception) { voucherStatus.Text = $"Voucher not generated: {exception.Message}"; }
                }),
                ActionButton("Provision selected on RouterOS", async (button, _) =>
                {
                    if (_routerSession is null) { voucherStatus.Text = "Connect and authenticate to RouterOS first."; return; }
                    if (voucherTable.SelectedItem is not object[] row) { voucherStatus.Text = "Select a generated voucher first."; return; }
                    if (voucherPackage.SelectedItem is not BusinessPackage selectedPackage) { voucherStatus.Text = "Select the matching active package first."; return; }
                    if (string.Equals(row[6]?.ToString(), "Revoked", StringComparison.OrdinalIgnoreCase)) { voucherStatus.Text = "Revoked vouchers cannot be provisioned."; return; }
                    if (MessageBox.Show($"Provision RouterOS hotspot user '{row[2]}' on the connected router?", "Confirm voucher provisioning", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    button.IsEnabled = false;
                    try
                    {
                        var export = await _routerSession.ExportConfigurationAsync();
                        await new ProtectedRouterBackupStore().SaveProtectedExportAsync(_routerSnapshot?.Identity ?? "connected-router", export);
                        var created = await _routerSession.AddHotspotUserAsync(row[2]!.ToString()!, row[3]!.ToString()!, selectedPackage.HotspotProfile, $"MATRIX voucher {row[1]}");
                        var provisionedName = created.TryGetValue("name", out var readBackName) && !string.IsNullOrWhiteSpace(readBackName) ? readBackName : row[2]!.ToString();
                        Database.SetVoucherStatus(row[0]!.ToString()!, "Provisioned");
                        Database.AddEvent("Voucher", $"Provisioned and verified RouterOS hotspot user '{provisionedName}' for voucher '{row[1]}'.");
                        voucherStatus.Text = $"RouterOS verified provisioned voucher credential '{row[1]}'.";
                        RefreshVouchers();
                    }
                    catch (Exception exception) { voucherStatus.Text = $"Voucher was not provisioned or verified: {exception.Message}"; }
                    finally { button.IsEnabled = true; }
                }),
                ActionButton("Revoke selected", (_, _) =>
                {
                    if (voucherTable.SelectedItem is not object[] row) { voucherStatus.Text = "Select a voucher first."; return; }
                    if (MessageBox.Show($"Mark voucher '{row[1]}' revoked?", "Confirm voucher revocation", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    try
                    {
                        Database.SetVoucherStatus(row[0]!.ToString()!, "Revoked");
                        Database.AddEvent("Voucher", $"Revoked local voucher '{row[1]}'. RouterOS user removal requires explicit separate action.");
                        voucherStatus.Text = $"Voucher '{row[1]}' marked revoked locally. Remove or disable the RouterOS credential separately before access is removed.";
                        RefreshVouchers();
                    }
                    catch (Exception exception) { voucherStatus.Text = $"Voucher revocation failed: {exception.Message}"; }
                }),
                ActionButton("Refresh vouchers", (_, _) => RefreshVouchers())
            }
        });
        if (voucherBusiness.Items.Count > 0) { RefreshVoucherPackages(); RefreshVouchers(); }
        root.Children.Add(voucherCard);

        var sessionsCard = Card("Active RouterOS hotspot sessions");
        var sessionsTable = MakeGrid(new[] { "RouterOS ID", "Username", "IP address", "MAC address", "Uptime", "Bytes in", "Bytes out" });
        sessionsTable.Columns[0].Visibility = Visibility.Collapsed;
        var sessionsStatus = Text(_routerSession is null ? "Connect and authenticate to a MikroTik to view active sessions." : "Active sessions not refreshed.");
        async Task RefreshSessionsAsync()
        {
            sessionsTable.Items.Clear();
            if (_routerSession is null) { sessionsStatus.Text = "No authenticated MikroTik session."; return; }
            try
            {
                foreach (var session in await _routerSession.ReadHotspotSessionsAsync())
                    sessionsTable.Items.Add(new object[] { session.GetValueOrDefault(".id", ""), session.GetValueOrDefault("user", ""), session.GetValueOrDefault("address", ""), session.GetValueOrDefault("mac-address", ""), session.GetValueOrDefault("uptime", ""), session.GetValueOrDefault("bytes-in", ""), session.GetValueOrDefault("bytes-out", "") });
                sessionsStatus.Text = $"RouterOS returned {sessionsTable.Items.Count} active session(s).";
            }
            catch (Exception exception) { sessionsStatus.Text = $"Could not read active sessions: {exception.Message}"; }
        }
        sessionsCard.Children.Add(sessionsStatus);
        sessionsCard.Children.Add(sessionsTable);
        sessionsCard.Children.Add(new WrapPanel
        {
            Children =
            {
                ActionButton("Refresh sessions", async (_, _) => await RefreshSessionsAsync()),
                ActionButton("Disconnect selected session", async (button, _) =>
                {
                    if (_routerSession is null || sessionsTable.SelectedItem is not object[] row || string.IsNullOrWhiteSpace(row[0]?.ToString())) { sessionsStatus.Text = "Select an active RouterOS session while connected."; return; }
                    if (MessageBox.Show($"Disconnect active hotspot session for '{row[1]}' from the MikroTik?", "Confirm session disconnect", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    button.IsEnabled = false;
                    try
                    {
                        await _routerSession.DisconnectHotspotSessionAsync(row[0]!.ToString()!);
                        Database.AddEvent("RouterOS hotspot", $"Disconnected and verified active session for '{row[1]}'.");
                        await RefreshSessionsAsync();
                    }
                    catch (Exception exception) { sessionsStatus.Text = $"RouterOS session disconnect was not verified: {exception.Message}"; }
                    finally { button.IsEnabled = true; }
                })
            }
        });
        root.Children.Add(sessionsCard);
        root.Children.Add(BusinessPackages("Local access packages", "Local catalog only. Packages are not assigned to RouterOS users or synchronized to a billing service."));
        root.Loaded += async (_, _) =>
        {
            await RefreshUsersAsync();
            await RefreshSessionsAsync();
        };
        return root;
    }

    private static FrameworkElement RouterWorkflow(string page)
    {
        var root = Root(page, "Router administration communicates with the selected device using authenticated RouterOS API credentials. Writes require confirmation and verified read-back.");
        var card = Card("Router connection");
        var testWarning = Text("DISCONNECTED · No RouterOS session is currently authenticated.");
        testWarning.Foreground = new SolidColorBrush(Color.FromRgb(176, 93, 12));
        card.Children.Add(testWarning);
        var fields = FieldRow("Router address", "192.168.56.2", "API port", "8729");
        card.Children.Add(fields.Panel);
        var user = new TextBox { Text = "admin", Width = 180, Height = 32, Margin = new Thickness(0, 8, 8, 0), Padding = new Thickness(8, 6, 8, 6) };
        var secret = new PasswordBox { Width = 180, Height = 32, Margin = new Thickness(0, 8, 8, 0), Padding = new Thickness(8, 6, 8, 6) };
        var useTls = new CheckBox { Content = "Use TLS (API-SSL)", IsChecked = true, Margin = new Thickness(4, 18, 12, 4), VerticalAlignment = VerticalAlignment.Center };
        var profileRegistry = new RouterProfileRegistryStore();
        var profileName = new TextBox { Text = "Local Router", Width = 180, Height = 32, Padding = new Thickness(8) };
        var profilePicker = new ComboBox { Width = 220, Height = 32, DisplayMemberPath = "Name" };
        void RefreshProfiles(SavedRouterProfile? selected = null)
        {
            profilePicker.ItemsSource = profileRegistry.LoadAll();
            profilePicker.SelectedItem = selected is null
                ? profilePicker.ItemsSource is IReadOnlyList<SavedRouterProfile> profiles ? profiles.FirstOrDefault() : null
                : profilePicker.ItemsSource is IReadOnlyList<SavedRouterProfile> updated ? updated.FirstOrDefault(profile => profile.Id == selected.Id) : null;
        }
        RefreshProfiles();
        if (profilePicker.SelectedItem is SavedRouterProfile initial)
        {
            profileName.Text = initial.Name;
            fields.First.Text = initial.Connection.Address;
            fields.Second.Text = initial.Connection.Port.ToString();
            user.Text = initial.Connection.Username;
            secret.Password = initial.Connection.Password;
            useTls.IsChecked = initial.Connection.UseTls;
        }
        card.Children.Add(new WrapPanel
        {
            Children =
            {
                LabeledInput("Saved profile name", profileName),
                LabeledInput("Saved router", profilePicker)
            }
        });
        profilePicker.SelectionChanged += (_, _) =>
        {
            if (profilePicker.SelectedItem is not SavedRouterProfile profile) return;
            profileName.Text = profile.Name;
            fields.First.Text = profile.Connection.Address;
            fields.Second.Text = profile.Connection.Port.ToString();
            user.Text = profile.Connection.Username;
            secret.Password = profile.Connection.Password;
            useTls.IsChecked = profile.Connection.UseTls;
        };
        var profileStore = new RouterProfileStore();
        try
        {
            if (profileStore.Load() is { } savedProfile)
            {
                fields.First.Text = savedProfile.Address;
                fields.Second.Text = savedProfile.Port.ToString();
                user.Text = savedProfile.Username;
                secret.Password = savedProfile.Password;
                useTls.IsChecked = savedProfile.UseTls;
            }
        }
        catch (Exception exception)
        {
            Database.AddEvent("Credentials", $"Could not load protected router profile: {exception.Message}");
        }
        var credentials = new WrapPanel { Margin = new Thickness(0, 0, 0, 8) };
        credentials.Children.Add(LabeledInput("Username", user));
        credentials.Children.Add(LabeledInput("Password", secret));
        card.Children.Add(credentials);
        card.Children.Add(useTls);
        var result = Text("Not connected.");
        card.Children.Add(ActionButton("Save protected credentials", (_, _) =>
        {
            try
            {
                if (!int.TryParse(fields.Second.Text.Trim(), out var profilePort)) throw new ArgumentException("Enter a valid API-SSL port before saving.");
                var connection = new RouterConnectionProfile(fields.First.Text.Trim(), profilePort, user.Text.Trim(), secret.Password, useTls.IsChecked == true);
                profileStore.Save(connection);
                var saved = profileRegistry.Save(profileName.Text, connection);
                RefreshProfiles(saved);
                Database.AddEvent("Credentials", "Router credentials and named profile protected with Windows DPAPI for the current user.");
                result.Text = "Router connection profile protected with Windows DPAPI for this Windows user. No router connection was attempted.";
            }
            catch (Exception exception) { result.Text = exception.Message; }
        }));
        var routerTable = MakeGrid(new[] { "RouterOS ID", "Interface", "Type", "Running", "Disabled" });
        routerTable.Columns[0].Visibility = Visibility.Collapsed;
        card.Children.Add(ActionButton("Connect to RouterOS", async (button, _) =>
        {
            if (!int.TryParse(fields.Second.Text.Trim(), out var port) || port is < 1 or > 65535)
            {
                result.Text = "Enter a valid TCP port.";
                return;
            }
            button.IsEnabled = false;
            result.Text = useTls.IsChecked == true
                ? "Connecting using TLS and authenticating with RouterOS API-SSL…"
                : "Connecting over plain RouterOS API…";
            try
            {
                if (_routerSession is not null)
                    await _routerSession.DisposeAsync();
                _routerSession = await RouterOsApiClient.ConnectAsync(fields.First.Text.Trim(), port, user.Text.Trim(), secret.Password, useTls: useTls.IsChecked == true, cancellationToken: default);
                var snapshot = await _routerSession.ReadSnapshotAsync();
                _routerSnapshot = snapshot;
                _routerLastConnectedAt = DateTime.Now;
                testWarning.Text = "LIVE ROUTER · Values below were read from the authenticated RouterOS device. This page currently performs read-only queries.";
                testWarning.Foreground = Green;
                var capabilityDetail = "Capabilities: RouterOS resource and package read succeeded; wireless/IPv6 paths are capability-tested separately.";
                try
                {
                    var capabilities = await _routerSession.ReadCapabilitiesAsync();
                    capabilityDetail = $"Capabilities: {capabilities.Architecture} · {capabilities.BoardName}/{capabilities.Model} · {capabilities.Packages.Count} packages · wireless={(capabilities.WirelessSupported ? "available" : "not available")} · IPv6={(capabilities.Ipv6Supported ? "available" : "not available")}";
                }
                catch (Exception capabilityException)
                {
                    capabilityDetail = $"Capabilities not fully verified: {capabilityException.Message}";
                }
                result.Text = $"Connected: {snapshot.Identity} · RouterOS {snapshot.Version} · uptime {snapshot.Uptime} · CPU {snapshot.CpuLoad}% · free memory {snapshot.FreeMemory}\n{capabilityDetail}";
                routerTable.Items.Clear();
                foreach (var item in snapshot.Interfaces)
                    routerTable.Items.Add(new[] { item.Id, item.Name, item.Type, item.Running, item.Disabled });
                Database.AddEvent("RouterOS", $"Read RouterOS identity '{snapshot.Identity}' and {snapshot.Interfaces.Count} interface(s).");
            }
            catch (Exception exception)
            {
                if (_routerSession is not null)
                    await _routerSession.DisposeAsync();
                _routerSession = null;
                _routerSnapshot = null;
                result.Text = RouterConnectionFailureClassifier.Describe(exception);
                Database.AddEvent("RouterOS", $"Connection attempt failed for {fields.First.Text.Trim()}:{port}.");
            }
            finally { button.IsEnabled = true; }
        }));
        card.Children.Add(routerTable);
        var newName = new TextBox { Width = 220, Height = 32, Padding = new Thickness(8, 6, 8, 6), Margin = new Thickness(0, 5, 8, 5) };
        card.Children.Add(LabeledInput("New interface name", newName));
        string? SelectedRouterInterfaceId() => routerTable.SelectedItem is object[] row ? row[0]?.ToString() : null;
        async Task UpdateInterfaceAsync(Func<RouterConfigurationService, string, Task<RouterConfigurationResult>> operation, string description)
        {
            var id = SelectedRouterInterfaceId();
            if (_routerSession is null || string.IsNullOrWhiteSpace(id))
            {
                result.Text = "Connect to a router and select an interface first.";
                return;
            }
            if (MessageBox.Show($"{description}\n\nThis may disconnect clients or this management session. Continue?", "Confirm router configuration", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes)
                return;
            result.Text = "Sending the requested operation and verifying router state…";
            try
            {
                result.Text = "Creating a protected pre-change export, applying the operation, and verifying router state…";
                var configuration = new RouterConfigurationService(_routerSession, new ProtectedRouterBackupStore(), fields.First.Text.Trim());
                var operationResult = await operation(configuration, id);
                var verified = operationResult.Interface;
                for (var index = 0; index < routerTable.Items.Count; index++)
                {
                    if (routerTable.Items[index] is object[] row && string.Equals(row[0]?.ToString(), id, StringComparison.Ordinal))
                    {
                        routerTable.Items.RemoveAt(index);
                        routerTable.Items.Insert(index, new[] { verified.Id, verified.Name, verified.Type, verified.Running, verified.Disabled });
                        break;
                    }
                }
                Database.AddEvent("RouterOS backup", $"Protected pre-change export saved to {operationResult.ProtectedBackupPath}.");
                Database.AddEvent("RouterOS configuration", $"Verified interface operation: {description} ({verified.Name}, {verified.Id}).");
                result.Text = $"Router confirmed the requested state for '{verified.Name}' (ID {verified.Id}). Encrypted pre-change export: {Path.GetFileName(operationResult.ProtectedBackupPath)}.";
            }
            catch (Exception exception)
            {
                Database.AddEvent("RouterOS configuration", $"Interface operation failed ({description}): {exception.Message}");
                result.Text = $"Operation was not verified: {exception.Message}";
            }
        }
        card.Children.Add(new WrapPanel
        {
            Children =
            {
                ActionButton("Enable selected", async (_, _) => await UpdateInterfaceAsync((service, id) => service.SetInterfaceEnabledAsync(id, true), "Enable the selected interface.")),
                ActionButton("Disable selected", async (_, _) => await UpdateInterfaceAsync((service, id) => service.SetInterfaceEnabledAsync(id, false), "Disable the selected interface.")),
                ActionButton("Rename selected", async (_, _) =>
                {
                    if (string.IsNullOrWhiteSpace(newName.Text)) { result.Text = "Enter a new interface name."; return; }
                    await UpdateInterfaceAsync((service, id) => service.RenameInterfaceAsync(id, newName.Text.Trim()), $"Rename the selected interface to '{newName.Text.Trim()}'.");
                }),
                ActionButton("Verify connection", async (_, _) =>
                {
                    if (_routerSession is null) { result.Text = "No live RouterOS session to verify."; return; }
                    try
                    {
                        var snapshot = await _routerSession.VerifyConnectionAsync();
                        result.Text = $"Connection verified: {snapshot.Identity} · RouterOS {snapshot.Version}.";
                        Database.AddEvent("RouterOS", $"Verified live RouterOS connection '{snapshot.Identity}'.");
                    }
                    catch (Exception exception) { result.Text = $"RouterOS connection verification failed: {exception.Message}"; }
                }),
                ActionButton("Reconnect", async (_, _) =>
                {
                    if (_routerSession is null) { result.Text = "No previous RouterOS session to reconnect."; return; }
                    try
                    {
                        var reconnected = await _routerSession.ReconnectAsync();
                        _routerSession = reconnected;
                        var snapshot = await reconnected.VerifyConnectionAsync();
                        _routerSnapshot = snapshot;
                        result.Text = $"Reconnected and verified: {snapshot.Identity} · RouterOS {snapshot.Version}.";
                        Database.AddEvent("RouterOS", $"Reconnected and verified RouterOS device '{snapshot.Identity}'.");
                    }
                    catch (Exception exception)
                    {
                        _routerSession = null;
                        _routerSnapshot = null;
                        result.Text = $"Reconnect failed: {RouterConnectionFailureClassifier.Describe(exception)}";
                    }
                }),
                ActionButton("Disconnect", async (_, _) =>
                {
                    if (_routerSession is not null) await _routerSession.DisposeAsync();
                    _routerSession = null;
                    _routerSnapshot = null;
                    routerTable.Items.Clear();
                    testWarning.Text = "DISCONNECTED · No router operation is currently available.";
                    testWarning.Foreground = Muted;
                    result.Text = "Router session closed.";
                }),
                ActionButton("Forget saved profile", (_, _) =>
                {
                    if (MessageBox.Show("Remove the saved DPAPI-protected router profile from this Windows account?", "Confirm", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    if (profilePicker.SelectedItem is SavedRouterProfile profile)
                        profileRegistry.Remove(profile.Id);
                    profileStore.Delete();
                    RefreshProfiles();
                    secret.Clear();
                    Database.AddEvent("Credentials", "Removed saved router profile.");
                    result.Text = "Saved router profile removed from this Windows account.";
                })
            }
        });
        card.Children.Add(ActionButton("Refresh live snapshot", async (button, _) =>
        {
            if (_routerSession is null)
            {
                result.Text = "Connect to a RouterOS device before refreshing live data.";
                return;
            }
            button.IsEnabled = false;
            try
            {
                var snapshot = await _routerSession.ReadSnapshotAsync();
                _routerSnapshot = snapshot;
                routerTable.Items.Clear();
                foreach (var item in snapshot.Interfaces)
                    routerTable.Items.Add(new[] { item.Id, item.Name, item.Type, item.Running, item.Disabled });
                result.Text = $"Live snapshot refreshed: {snapshot.Identity} · RouterOS {snapshot.Version} · uptime {snapshot.Uptime} · CPU {snapshot.CpuLoad}% · free memory {snapshot.FreeMemory}.";
                Database.AddEvent("RouterOS", $"Refreshed live RouterOS snapshot '{snapshot.Identity}' with {snapshot.Interfaces.Count} interface(s).");
            }
            catch (Exception exception)
            {
                result.Text = $"Live snapshot refresh failed: {exception.Message}";
            }
            finally { button.IsEnabled = true; }
        }));
        card.Children.Add(result);
        root.Children.Add(card);
        return root;
    }

    private static FrameworkElement Diagnostics()
    {
        var root = Root("Network Diagnostics", "Run direct checks against a host you are authorized to test.");
        var card = Card("Diagnostic tools");
        var host = new TextBox { Text = "1.1.1.1", Width = 260, Height = 34, Padding = new Thickness(8), Margin = new Thickness(0, 4, 8, 10) };
        var output = new TextBox { IsReadOnly = true, AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, MinHeight = 180, Margin = new Thickness(0, 8, 0, 0), Padding = new Thickness(9), Background = new SolidColorBrush(Color.FromRgb(247, 249, 252)), BorderBrush = new SolidColorBrush(Color.FromRgb(228, 232, 240)) };
        card.Children.Add(LabeledInput("Target hostname or IP", host));
        card.Children.Add(new WrapPanel
        {
            Children =
            {
                ActionButton("Ping", async (_, _) => { var result = await NetworkServices.PingAsync(host.Text.Trim()); output.Text = result.Message; Database.AddEvent("Ping", $"{host.Text}: {result.Message}"); }),
                ActionButton("DNS lookup", async (_, _) => { try { output.Text = string.Join(Environment.NewLine, await NetworkServices.DnsLookupAsync(host.Text.Trim())); } catch (Exception ex) { output.Text = ex.Message; } }),
                ActionButton("Traceroute", async (_, _) => { output.Text = "Tracing route…"; try { output.Text = string.Join(Environment.NewLine, await NetworkServices.TraceRouteAsync(host.Text.Trim())); } catch (Exception ex) { output.Text = ex.Message; } })
            }
        });
        var url = new TextBox { Text = "https://example.com", Width = 260, Height = 34, Padding = new Thickness(8), Margin = new Thickness(0, 12, 8, 0) };
        card.Children.Add(LabeledInput("HTTP/HTTPS URL", url));
        card.Children.Add(ActionButton("Test HTTP response", async (_, _) => { try { output.Text = await NetworkServices.HttpCheckAsync(url.Text.Trim()); } catch (Exception exception) { output.Text = exception.Message; } }));
        var port = new TextBox { Text = "443", Width = 90, Height = 34, Padding = new Thickness(8), Margin = new Thickness(0, 10, 8, 0) };
        card.Children.Add(LabeledInput("Single TCP port (authorized targets only)", port));
        card.Children.Add(ActionButton("Check this port", async (_, _) =>
        {
            if (!int.TryParse(port.Text, out var portNumber) || portNumber is < 1 or > 65535) { output.Text = "Enter a TCP port from 1 to 65535."; return; }
            var open = await NetworkServices.IsTcpPortOpenAsync(host.Text.Trim(), portNumber);
            output.Text = $"{host.Text.Trim()}:{portNumber} is {(open ? "reachable" : "not reachable")}. This checks one explicitly entered TCP port only.";
        }));
        card.Children.Add(output);
        root.Children.Add(card);
        return root;
    }

    private static FrameworkElement NetworkTools()
    {
        var root = Root("Network Tools", "Local subnet calculator and direct checks. Scanner actions require a target you are authorized to administer.");
        var subnet = Card("IPv4 subnet calculator");
        var address = new TextBox { Text = "192.168.1.10", Width = 190, Height = 34, Padding = new Thickness(8) };
        var prefix = new TextBox { Text = "24", Width = 90, Height = 34, Padding = new Thickness(8) };
        var form = new WrapPanel();
        form.Children.Add(LabeledInput("IPv4 address", address));
        form.Children.Add(LabeledInput("Prefix length", prefix));
        var result = Text("Enter an IPv4 address and prefix to calculate the network.");
        subnet.Children.Add(form);
        subnet.Children.Add(ActionButton("Calculate subnet", (_, _) =>
        {
            if (!IPAddress.TryParse(address.Text.Trim(), out var parsed) || parsed.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork || !int.TryParse(prefix.Text.Trim(), out var bits) || bits is < 0 or > 32)
            {
                result.Text = "Enter a valid IPv4 address and prefix from 0 to 32.";
                return;
            }
            var subnet = Ipv4SubnetCalculator.Calculate(parsed, bits);
            result.Text = $"Network: {subnet.Network}/{subnet.PrefixLength}\nMask: {subnet.Netmask}\nFirst host: {subnet.FirstHost ?? "N/A"}\nLast host: {subnet.LastHost ?? "N/A"}\nBroadcast: {subnet.Broadcast}\nUsable host count: {subnet.UsableHostCount:N0}";
        }));
        subnet.Children.Add(result);
        root.Children.Add(subnet);

        var portScan = Card("Authorized TCP port scan");
        portScan.Children.Add(Text("Scan one explicitly entered host. Limited to 256 ports with bounded concurrency; confirm that you are authorized before each scan."));
        var scanTarget = new TextBox { Text = "192.168.1.1", Width = 220, Height = 34, Padding = new Thickness(8) };
        var scanStartPort = new TextBox { Text = "1", Width = 90, Height = 34, Padding = new Thickness(8) };
        var scanEndPort = new TextBox { Text = "128", Width = 90, Height = 34, Padding = new Thickness(8) };
        var scanInputs = new WrapPanel();
        scanInputs.Children.Add(LabeledInput("Authorized target host", scanTarget));
        scanInputs.Children.Add(LabeledInput("First TCP port", scanStartPort));
        scanInputs.Children.Add(LabeledInput("Last TCP port", scanEndPort));
        portScan.Children.Add(scanInputs);
        var portScanStatus = Text("Ready. No scan has been run.");
        var portScanTable = MakeGrid(new[] { "Port", "Service", "State", "Response time" });
        void CancelPortScan() => _activeTcpPortScan?.Cancel();
        var startPortScanButton = ActionButton("Scan authorized TCP range", async (button, _) =>
        {
            var scanHost = scanTarget.Text.Trim();
            if (!int.TryParse(scanStartPort.Text.Trim(), out var firstPort) || !int.TryParse(scanEndPort.Text.Trim(), out var lastPort))
            {
                portScanStatus.Text = "Enter numeric first and last port values.";
                return;
            }
            if (MessageBox.Show($"Scan TCP ports {firstPort}-{lastPort} on {scanHost}? Continue only if you are authorized to test this target.", "Confirm authorized port scan", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes)
                return;

            var scanCancellation = new CancellationTokenSource();
            _activeTcpPortScan = scanCancellation;
            button.IsEnabled = false;
            portScanTable.Items.Clear();
            portScanStatus.Text = "Scanning the selected TCP ports…";
            try
            {
                var results = await NetworkServices.ScanTcpPortsAsync(scanHost, firstPort, lastPort, timeoutMs: 750, maxConcurrency: 16, cancellationToken: scanCancellation.Token);
                foreach (var scan in results)
                    portScanTable.Items.Add(new object[] { scan.Port, scan.Service, scan.State, scan.ResponseTimeMs is null ? "—" : $"{scan.ResponseTimeMs} ms" });
                portScanStatus.Text = $"Completed {results.Count} port checks on {scanHost}; {results.Count(scan => scan.State == "Open")} open. Closed, unreachable and timeout results are distinguished.";
                Database.AddEvent("TCP port scan", $"Checked {results.Count} explicitly selected TCP ports on {scanHost}; {results.Count(scan => scan.State == "Open")} open.");
            }
            catch (OperationCanceledException)
            {
                portScanStatus.Text = "Port scan cancelled.";
            }
            catch (Exception exception)
            {
                portScanStatus.Text = $"Port scan failed: {exception.Message}";
            }
            finally
            {
                if (ReferenceEquals(_activeTcpPortScan, scanCancellation))
                    _activeTcpPortScan = null;
                scanCancellation.Dispose();
                button.IsEnabled = true;
            }
        });
        portScan.Children.Add(new WrapPanel
        {
            Children =
            {
                startPortScanButton,
                ActionButton("Cancel scan", (_, _) => CancelPortScan())
            }
        });
        portScan.Children.Add(portScanStatus);
        portScan.Children.Add(portScanTable);
        root.Children.Add(portScan);

        var probes = Card("Connectivity and protocol tools");
        var domain = new TextBox { Text = "example.com", Width = 220, Height = 34, Padding = new Thickness(8) };
        var dnsOutput = Text("DNS timing measures resolver response time for the entered hostname.");
        probes.Children.Add(LabeledInput("DNS hostname", domain));
        probes.Children.Add(ActionButton("Measure DNS × 5", async (button, _) =>
        {
            button.IsEnabled = false;
            dnsOutput.Text = "Measuring DNS…";
            try
            {
                var result = await NetworkServices.MeasureDnsAsync(domain.Text.Trim());
                dnsOutput.Text = $"DNS successes {result.Successful}/{result.Requested} · average {result.AverageMilliseconds?.ToString("0.0") ?? "—"} ms\nAddresses: {string.Join(", ", result.Addresses)}\n{result.Error}";
            }
            catch (Exception exception) { dnsOutput.Text = exception.Message; }
            finally { button.IsEnabled = true; }
        }));
        probes.Children.Add(dnsOutput);

        var publicIp = Text("Not checked.");
        probes.Children.Add(ActionButton("Check public IPv4", async (button, _) =>
        {
            button.IsEnabled = false;
            try { publicIp.Text = $"Public IPv4: {await NetworkServices.GetPublicIpv4Async()} (Cloudflare trace endpoint)"; }
            catch (Exception exception) { publicIp.Text = $"Lookup failed: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        probes.Children.Add(publicIp);

        var tlsHost = new TextBox { Text = "example.com", Width = 220, Height = 34, Padding = new Thickness(8) };
        var tlsOutput = Text("TLS checks use normal Windows certificate validation; invalid certificates fail the connection.");
        probes.Children.Add(LabeledInput("TLS host (port 443)", tlsHost));
        probes.Children.Add(ActionButton("Inspect TLS certificate", async (button, _) =>
        {
            button.IsEnabled = false;
            try
            {
                var certificate = await NetworkServices.InspectTlsCertificateAsync(tlsHost.Text.Trim());
                tlsOutput.Text = $"Subject: {certificate.Subject}\nIssuer: {certificate.Issuer}\nValid: {certificate.NotBefore:g} to {certificate.NotAfter:g}\nProtocol: {certificate.Protocol} · expired: {certificate.IsExpired}";
            }
            catch (Exception exception) { tlsOutput.Text = $"TLS inspection failed: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        probes.Children.Add(tlsOutput);

        var mtuHost = new TextBox { Text = "1.1.1.1", Width = 220, Height = 34, Padding = new Thickness(8) };
        var mtuOutput = Text("IPv4 path MTU uses ICMP with the don't-fragment flag; firewalls may make the result inconclusive.");
        probes.Children.Add(LabeledInput("MTU target", mtuHost));
        probes.Children.Add(ActionButton("Probe path MTU", async (button, _) =>
        {
            button.IsEnabled = false;
            try
            {
                var mtu = await NetworkServices.ProbePathMtuAsync(mtuHost.Text.Trim());
                mtuOutput.Text = $"Largest successful payload: {mtu.MaximumPayloadBytes} bytes · estimated IPv4 path MTU: {mtu.EstimatedPathMtuBytes} bytes. Target: {mtu.Target}.";
            }
            catch (Exception exception) { mtuOutput.Text = $"MTU measurement inconclusive: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        probes.Children.Add(mtuOutput);

        var wolMac = new TextBox { Width = 190, Height = 34, Padding = new Thickness(8) };
        var wolBroadcast = new TextBox { Text = "192.168.1.255", Width = 160, Height = 34, Padding = new Thickness(8) };
        var wolStatus = Text("Wake-on-LAN sends one magic packet to the entered private broadcast address. Target device must support WOL.");
        probes.Children.Add(LabeledInput("Target MAC address", wolMac));
        probes.Children.Add(LabeledInput("Private LAN broadcast IPv4", wolBroadcast));
        probes.Children.Add(ActionButton("Send Wake-on-LAN packet", async (_, _) =>
        {
            if (!IPAddress.TryParse(wolBroadcast.Text.Trim(), out var broadcast)) { wolStatus.Text = "Enter a valid private IPv4 broadcast address."; return; }
            if (MessageBox.Show($"Send one Wake-on-LAN packet for {wolMac.Text.Trim()} to {broadcast}:9?", "Confirm Wake-on-LAN", MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;
            try
            {
                await NetworkServices.SendWakeOnLanAsync(wolMac.Text.Trim(), broadcast);
                wolStatus.Text = "Magic packet sent. Device wake-up is not guaranteed or confirmed by this operation.";
            }
            catch (Exception exception) { wolStatus.Text = $"Wake-on-LAN send failed: {exception.Message}"; }
        }));
        probes.Children.Add(wolStatus);
        root.Children.Add(probes);

        var tools = Card("Direct diagnostics");
        tools.Children.Add(Text("Ping, DNS, HTTP response check, traceroute and single-port reachability are available on Network Diagnostics."));
        tools.Children.Add(ActionButton("Open diagnostics", (_, _) =>
        {
            if (Application.Current.MainWindow is MainWindow window)
                window.NavigateFromTool("Network Diagnostics");
        }));
        root.Children.Add(tools);
        var connections = Card("Windows TCP connection monitor");
        var connectionTable = MakeGrid(new[] { "Local endpoint", "Remote endpoint", "State" });
        void RefreshConnections()
        {
            connectionTable.Items.Clear();
            foreach (var connection in NetworkServices.GetActiveTcpConnections())
                connectionTable.Items.Add(new[] { connection.LocalEndpoint, connection.RemoteEndpoint, connection.State });
        }
        RefreshConnections();
        connections.Children.Add(Text("Snapshot of TCP connections owned by this Windows computer. This is not router-wide connection tracking."));
        connections.Children.Add(connectionTable);
        connections.Children.Add(ActionButton("Refresh connections", (_, _) => RefreshConnections()));
        root.Children.Add(connections);
        return root;
    }

    private static FrameworkElement SpeedTest()
    {
        var root = Root("Internet Speed Test", "Internet upload/download measurements require connectivity. ICMP latency/loss/jitter are target-specific. None of these tests measures LAN throughput.");
        var card = Card("Internet download measurement");
        var result = Text("Ready. The test downloads up to 5 MB from Cloudflare and requires internet access.");
        card.Children.Add(result);
        card.Children.Add(ActionButton("Start download test", async (button, _) =>
        {
            button.IsEnabled = false;
            result.Text = "Downloading test payload…";
            try
            {
                var speed = await NetworkServices.MeasureDownloadMbpsAsync();
                result.Text = $"Measured download: {speed:0.00} Mbps. Captured at {DateTime.Now:T}.";
                Database.AddEvent("Speed test", $"Measured internet download at {speed:0.00} Mbps.");
            }
            catch (Exception exception) { result.Text = $"Test failed: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        root.Children.Add(card);

        var uploadCard = Card("Internet upload measurement");
        var uploadResult = Text("Ready. The test uploads a randomly generated 2 MB payload to Cloudflare.");
        uploadCard.Children.Add(uploadResult);
        uploadCard.Children.Add(ActionButton("Start upload test", async (button, _) =>
        {
            button.IsEnabled = false;
            uploadResult.Text = "Uploading test payload…";
            try
            {
                var speed = await NetworkServices.MeasureUploadMbpsAsync();
                uploadResult.Text = $"Measured upload: {speed:0.00} Mbps. This tests internet upload, not LAN capacity.";
                Database.AddEvent("Speed test", $"Measured internet upload at {speed:0.00} Mbps.");
            }
            catch (Exception exception) { uploadResult.Text = $"Upload test failed: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        root.Children.Add(uploadCard);

        var latencyCard = Card("Target latency, packet loss, and jitter");
        var target = new TextBox { Text = "1.1.1.1", Width = 220, Height = 34, Padding = new Thickness(8) };
        var summary = Text("No measurement yet.");
        latencyCard.Children.Add(LabeledInput("Host you are authorized to test", target));
        latencyCard.Children.Add(ActionButton("Measure 10 ICMP samples", async (button, _) =>
        {
            button.IsEnabled = false;
            summary.Text = "Sending 10 ICMP probes…";
            try
            {
                var metrics = await LatencyMetrics.MeasureAsync(target.Text.Trim());
                summary.Text = $"Sent {metrics.Sent} · received {metrics.Received} · loss {metrics.PacketLossPercent:0.0}%\nMinimum {metrics.MinimumMs?.ToString() ?? "—"} ms · average {metrics.AverageMs?.ToString() ?? "—"} ms · maximum {metrics.MaximumMs?.ToString() ?? "—"} ms · mean absolute jitter {metrics.JitterMs?.ToString("0.0") ?? "—"} ms";
                Database.AddEvent("Latency test", $"Measured {metrics.Sent} ICMP samples to {target.Text.Trim()}; packet loss {metrics.PacketLossPercent:0.0}%.");
            }
            catch (Exception exception) { summary.Text = $"Measurement failed: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        latencyCard.Children.Add(summary);
        root.Children.Add(latencyCard);
        return root;
    }

    private static FrameworkElement BandwidthMonitor()
    {
        var root = Root("Bandwidth Monitoring", "Host-level adapter byte counters sampled live. Windows does not attribute these totals to individual LAN devices.");
        var card = Card("Interface throughput");
        var selector = new ComboBox { Width = 320, Height = 34, Margin = new Thickness(0, 6, 0, 10), DisplayMemberPath = "Name", ItemsSource = NetworkServices.GetInterfaces().Where(item => item.Status == "Up").ToArray() };
        var values = Text("Choose an active interface to begin sampling.");
        card.Children.Add(LabeledInput("Adapter", selector));
        card.Children.Add(values);
        var timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        long previousReceived = 0, previousSent = 0;
        timer.Tick += (_, _) =>
        {
            if (selector.SelectedItem is not LocalInterface selected) return;
            var current = NetworkServices.GetInterfaces().FirstOrDefault(item => item.Name == selected.Name);
            if (current is null) return;
            var down = Math.Max(0, current.ReceivedBytes - previousReceived) * 8d / 1_000_000d;
            var up = Math.Max(0, current.SentBytes - previousSent) * 8d / 1_000_000d;
            values.Text = $"Download: {down:0.000} Mbps     Upload: {up:0.000} Mbps\nReceive total: {FormatBytes(current.ReceivedBytes)}     Send total: {FormatBytes(current.SentBytes)}\nSample interval: 1 second · host adapter counters";
            previousReceived = current.ReceivedBytes;
            previousSent = current.SentBytes;
        };
        selector.SelectionChanged += (_, _) =>
        {
            timer.Stop();
            if (selector.SelectedItem is LocalInterface selected)
            {
                var current = NetworkServices.GetInterfaces().FirstOrDefault(item => item.Name == selected.Name);
                previousReceived = current?.ReceivedBytes ?? 0;
                previousSent = current?.SentBytes ?? 0;
                timer.Start();
            }
        };
        root.Unloaded += (_, _) => timer.Stop();
        root.Children.Add(card);
        var routerCard = Card("RouterOS interface traffic snapshot");
        var routerInterface = new TextBox { Text = "ether1", Width = 220, Height = 34, Padding = new Thickness(8) };
        var routerStatus = Text("Connect to RouterOS to read per-interface traffic counters. Values are router-port counters, not internet speed.");
        routerCard.Children.Add(LabeledInput("RouterOS interface name", routerInterface));
        routerCard.Children.Add(ActionButton("Read router traffic now", async (button, _) =>
        {
            if (_routerSession is null)
            {
                routerStatus.Text = "No live RouterOS session. Connect to the router first.";
                return;
            }
            button.IsEnabled = false;
            try
            {
                var counters = await _routerSession.ReadInterfaceTrafficAsync(routerInterface.Text.Trim());
                counters.TryGetValue("rx-bits-per-second", out var receiveRate);
                counters.TryGetValue("tx-bits-per-second", out var transmitRate);
                routerStatus.Text = $"RouterOS {routerInterface.Text.Trim()} · receive {receiveRate ?? "not reported"} bps · transmit {transmitRate ?? "not reported"} bps · sampled {DateTime.Now:T}.";
                Database.AddEvent("Router monitoring", $"Read RouterOS traffic counters for interface {routerInterface.Text.Trim()}.");
            }
            catch (Exception exception) { routerStatus.Text = $"Router traffic read failed: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        routerCard.Children.Add(routerStatus);
        root.Children.Add(routerCard);

        var monitorCard = Card("Background availability monitors");
        var monitorName = new TextBox { Width = 180, Height = 34, Padding = new Thickness(8) };
        var monitorTarget = new TextBox { Width = 220, Height = 34, Padding = new Thickness(8) };
        var monitorKind = new ComboBox { Width = 120, Height = 34, ItemsSource = new[] { "Ping", "Gateway", "Internet", "Tcp" }, SelectedIndex = 0 };
        var monitorInterval = new TextBox { Width = 100, Height = 34, Text = "30", Padding = new Thickness(8) };
        var monitorLatency = new TextBox { Width = 100, Height = 34, Text = "100", Padding = new Thickness(8) };
        var monitorLoss = new TextBox { Width = 100, Height = 34, Text = "5", Padding = new Thickness(8) };
        var monitorStatus = Text("Targets are persisted and sampled by the application-lifetime background worker.");
        var monitorTable = MakeGrid(new[] { "Monitor ID", "Name", "Target", "Kind", "Interval", "Latency limit", "Loss limit", "Enabled" });
        monitorTable.Columns[0].Visibility = Visibility.Collapsed;
        var alertTable = MakeGrid(new[] { "Alert ID", "Target", "Opened", "Recovered", "Severity", "Message", "Acknowledged" });
        alertTable.Columns[0].Visibility = Visibility.Collapsed;

        void RefreshMonitors()
        {
            monitorTable.Items.Clear();
            foreach (var target in Database.GetMonitoringTargets())
                monitorTable.Items.Add(new object[] { target.Id, target.Name, target.Target, target.Kind, $"{target.IntervalSeconds}s", target.LatencyThresholdMs?.ToString("0.0") ?? "—", target.PacketLossThresholdPercent?.ToString("0.0") ?? "—", target.Enabled ? "Yes" : "No" });
            alertTable.Items.Clear();
            foreach (var alert in Database.GetMonitoringAlerts(true))
                alertTable.Items.Add(new object[] { alert.Id, alert.TargetId, alert.OpenedAt.ToString("g"), alert.RecoveredAt?.ToString("g") ?? "Open", alert.Severity, alert.Message, alert.Acknowledged ? "Yes" : "No" });
        }

        monitorTable.SelectionChanged += (_, _) =>
        {
            if (monitorTable.SelectedItem is not object[] row) return;
            monitorName.Text = row[1]?.ToString() ?? "";
            monitorTarget.Text = row[2]?.ToString() ?? "";
            monitorKind.SelectedItem = row[3]?.ToString();
            monitorInterval.Text = (row[4]?.ToString() ?? "30s").TrimEnd('s');
            monitorLatency.Text = row[5]?.ToString() == "—" ? "" : row[5]?.ToString() ?? "";
            monitorLoss.Text = row[6]?.ToString() == "—" ? "" : row[6]?.ToString() ?? "";
        };

        monitorCard.Children.Add(new WrapPanel
        {
            Children =
            {
                LabeledInput("Monitor name", monitorName),
                LabeledInput("Host / IP / TCP host:port", monitorTarget),
                LabeledInput("Kind", monitorKind),
                LabeledInput("Interval seconds", monitorInterval),
                LabeledInput("Latency limit ms", monitorLatency),
                LabeledInput("Packet-loss limit %", monitorLoss)
            }
        });
        monitorCard.Children.Add(monitorStatus);
        monitorCard.Children.Add(monitorTable);
        monitorCard.Children.Add(new WrapPanel
        {
            Children =
            {
                ActionButton("Save monitor", (_, _) =>
                {
                    if (!int.TryParse(monitorInterval.Text, out var interval) || interval is < 5 or > 3600)
                    { monitorStatus.Text = "Interval must be from 5 to 3600 seconds."; return; }
                    double? latency = null;
                    double? loss = null;
                    if (!string.IsNullOrWhiteSpace(monitorLatency.Text) && (!double.TryParse(monitorLatency.Text, out var parsedLatency) || parsedLatency is < 1 or > 60000))
                    { monitorStatus.Text = "Latency threshold is invalid."; return; }
                    else if (!string.IsNullOrWhiteSpace(monitorLatency.Text)) latency = double.Parse(monitorLatency.Text);
                    if (!string.IsNullOrWhiteSpace(monitorLoss.Text) && (!double.TryParse(monitorLoss.Text, out var parsedLoss) || parsedLoss is < 0 or > 100))
                    { monitorStatus.Text = "Packet-loss threshold is invalid."; return; }
                    else if (!string.IsNullOrWhiteSpace(monitorLoss.Text)) loss = double.Parse(monitorLoss.Text);
                    try
                    {
                        var id = monitorTable.SelectedItem is object[] selectedRow ? selectedRow[0]?.ToString() ?? "" : "";
                        var target = Database.SaveMonitoringTarget(new MonitoringTargetRecord(id, monitorName.Text, monitorTarget.Text, monitorKind.SelectedItem?.ToString() ?? "Ping", interval, latency, loss, true, DateTime.UtcNow));
                        monitorStatus.Text = $"Monitor '{target.Name}' saved for background sampling.";
                        RefreshMonitors();
                    }
                    catch (Exception exception) { monitorStatus.Text = $"Monitor not saved: {exception.Message}"; }
                }),
                ActionButton("Delete selected monitor", (_, _) =>
                {
                    if (monitorTable.SelectedItem is not object[] row) { monitorStatus.Text = "Select a monitor first."; return; }
                    if (MessageBox.Show($"Delete monitor '{row[1]}' and its historical samples/alerts?", "Confirm monitor deletion", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
                    Database.DeleteMonitoringTarget(row[0]!.ToString()!);
                    monitorStatus.Text = $"Monitor '{row[1]}' deleted.";
                    RefreshMonitors();
                }),
                ActionButton("Acknowledge selected alert", (_, _) =>
                {
                    if (alertTable.SelectedItem is not object[] row || !long.TryParse(row[0]?.ToString(), out var alertId)) { monitorStatus.Text = "Select an alert first."; return; }
                    Database.AcknowledgeMonitoringAlert(alertId);
                    monitorStatus.Text = "Alert acknowledged.";
                    RefreshMonitors();
                }),
                ActionButton("Refresh monitors", (_, _) => RefreshMonitors())
            }
        });
        monitorCard.Children.Add(Text("Open alerts are deduplicated. A later healthy sample closes the alert and records recovery."));
        monitorCard.Children.Add(alertTable);
        RefreshMonitors();
        root.Children.Add(monitorCard);
        return root;
    }

    private static FrameworkElement Packages(string title, string description)
    {
        var root = Root(title, description);
        var card = Card("Local package catalog");
        var form = new WrapPanel();
        var name = NewField("Name", 140, "1 Hour");
        var price = NewField("Price", 90, "10");
        var validity = NewField("Minutes", 90, "60");
        var download = NewField("Download Kbps", 110, "5000");
        var upload = NewField("Upload Kbps", 110, "2000");
        form.Children.Add(name.Container); form.Children.Add(price.Container); form.Children.Add(validity.Container); form.Children.Add(download.Container); form.Children.Add(upload.Container);
        card.Children.Add(form);
        var table = MakeGrid(new[] { "ID", "Name", "Price", "Currency", "Minutes", "Down Kbps", "Up Kbps", "Published" });
        void Refresh()
        {
            table.Items.Clear();
            foreach (var item in Database.GetPackages())
                table.Items.Add(new object[] { item.Id, item.Name, item.Price, item.Currency, item.ValidityMinutes, item.DownloadKbps, item.UploadKbps, item.Published });
        }
        Refresh();
        card.Children.Add(table);
        var message = Text("Package data is stored locally. No billing or hotspot profile is applied to a router.");
        card.Children.Add(ActionButton("Save package", (_, _) =>
        {
            if (string.IsNullOrWhiteSpace(name.Input.Text) || !decimal.TryParse(price.Input.Text, out var cost) || !int.TryParse(validity.Input.Text, out var minutes) || !int.TryParse(download.Input.Text, out var down) || !int.TryParse(upload.Input.Text, out var up) || cost < 0 || minutes < 1 || down < 0 || up < 0)
            {
                message.Text = "Enter a name, non-negative price and rates, and a positive validity period.";
                return;
            }
            try
            {
                Database.SavePackage(new StoredPackage(0, name.Input.Text.Trim(), cost, "KES", minutes, down, up, false));
                Database.AddEvent("Package", $"Saved local package '{name.Input.Text.Trim()}'.");
                Refresh();
                message.Text = "Saved to the local package catalog. Not published and not applied to a router.";
            }
            catch (Exception exception) { message.Text = exception.Message; }
        }));
        card.Children.Add(ActionButton("Delete selected", (_, _) =>
        {
            if (table.SelectedItem is object[] row && long.TryParse(row[0]?.ToString(), out var id))
            {
                if (MessageBox.Show("Delete the selected local package?", "Confirm deletion", MessageBoxButton.YesNo, MessageBoxImage.Warning) == MessageBoxResult.Yes)
                {
                    Database.DeletePackage(id);
                    Database.AddEvent("Package", $"Deleted local package id {id}.");
                    Refresh();
                }
            }
        }));
        card.Children.Add(message);
        root.Children.Add(card);
        return root;
    }

    private static FrameworkElement BusinessPackages(string title, string description)
    {
        var root = Root(title, description);
        var businessCard = Card("Business scope");
        var businessPicker = new ComboBox { Width = 260, Height = 34, DisplayMemberPath = "Name", Margin = new Thickness(0, 4, 8, 8) };
        var newBusiness = new TextBox { Width = 170, Height = 34, Text = "New business", Padding = new Thickness(8), Margin = new Thickness(0, 4, 8, 8) };
        var currency = new TextBox { Width = 80, Height = 34, Text = "KES", Padding = new Thickness(8), Margin = new Thickness(0, 4, 8, 8) };
        var businessMessage = Text("Local businesses and packages are stored on this device. They are not MATRIX accounts until synchronized through a verified API.");
        businessCard.Children.Add(LabeledInput("Current business", businessPicker));
        businessCard.Children.Add(new WrapPanel
        {
            Children =
            {
                LabeledInput("New business name", newBusiness),
                LabeledInput("Currency", currency)
            }
        });
        businessCard.Children.Add(businessMessage);
        root.Children.Add(businessCard);

        var packageCard = Card("Subscription packages");
        var name = NewField("Name", 140, "1 Hour");
        var packageDescription = NewField("Description", 180, "");
        var price = NewField("Price", 90, "10");
        var validity = NewField("Minutes", 90, "60");
        var download = NewField("Download Kbps", 105, "5000");
        var upload = NewField("Upload Kbps", 105, "2000");
        var dataLimit = NewField("Data cap MB (optional)", 130, "");
        var maxDevices = NewField("Max devices", 90, "1");
        var hotspotProfile = NewField("Hotspot profile", 130, "default");
        var routerAddress = NewField("Router address", 145, "");
        var active = new CheckBox { Content = "Active locally", IsChecked = false, Margin = new Thickness(4, 18, 12, 4), VerticalAlignment = VerticalAlignment.Center };
        var form = new WrapPanel();
        foreach (var field in new[] { name, packageDescription, price, validity, download, upload, dataLimit, maxDevices, hotspotProfile, routerAddress })
            form.Children.Add(field.Container);
        form.Children.Add(active);
        packageCard.Children.Add(form);

        var table = MakeGrid(new[] { "Id", "Name", "Description", "Price", "Currency", "Minutes", "Down Kbps", "Up Kbps", "Data bytes", "Devices", "Profile", "Router", "Active" });
        table.Columns[0]!.Visibility = Visibility.Collapsed;
        packageCard.Children.Add(table);

        void RefreshPackages()
        {
            table.Items.Clear();
            if (businessPicker.SelectedItem is not LocalBusiness selectedBusiness) return;
            foreach (var item in Database.GetBusinessPackages(selectedBusiness.Id))
                table.Items.Add(new object[] { item.Id, item.Name, item.Description, item.Price, item.Currency, item.ValidityMinutes, item.DownloadKbps, item.UploadKbps, item.DataLimitBytes?.ToString() ?? "—", item.MaxDevices, item.HotspotProfile, item.RouterAddress ?? "—", item.IsActive ? "Yes" : "No" });
        }

        void RefreshBusinesses(string? selectedId = null)
        {
            businessPicker.ItemsSource = Database.GetBusinesses();
            businessPicker.SelectedItem = Database.GetBusinesses().FirstOrDefault(item => item.Id == selectedId)
                ?? Database.GetBusinesses().FirstOrDefault();
            if (businessPicker.SelectedItem is LocalBusiness selectedBusiness)
                currency.Text = selectedBusiness.Currency;
            RefreshPackages();
        }

        businessPicker.SelectionChanged += (_, _) =>
        {
            if (businessPicker.SelectedItem is LocalBusiness selectedBusiness)
                currency.Text = selectedBusiness.Currency;
            RefreshPackages();
        };
        businessCard.Children.Add(ActionButton("Add business", (_, _) =>
        {
            try
            {
                var business = new LocalBusiness(Guid.NewGuid().ToString("N"), newBusiness.Text.Trim(), currency.Text.Trim(), DateTime.UtcNow);
                Database.SaveBusiness(business);
                Database.AddEvent("Business", $"Created local business '{business.Name}'.");
                RefreshBusinesses(business.Id);
            }
            catch (Exception exception) { businessMessage.Text = exception.Message; }
        }));
        table.SelectionChanged += (_, _) =>
        {
            if (table.SelectedItem is not object[] row) return;
            name.Input.Text = row[1]?.ToString() ?? "";
            packageDescription.Input.Text = row[2]?.ToString() ?? "";
            price.Input.Text = row[3]?.ToString() ?? "";
            validity.Input.Text = row[5]?.ToString() ?? "";
            download.Input.Text = row[6]?.ToString() ?? "";
            upload.Input.Text = row[7]?.ToString() ?? "";
            dataLimit.Input.Text = row[8]?.ToString() == "—" ? "" : row[8]?.ToString() ?? "";
            maxDevices.Input.Text = row[9]?.ToString() ?? "1";
            hotspotProfile.Input.Text = row[10]?.ToString() ?? "";
            routerAddress.Input.Text = row[11]?.ToString() == "—" ? "" : row[11]?.ToString() ?? "";
            active.IsChecked = string.Equals(row[12]?.ToString(), "Yes", StringComparison.OrdinalIgnoreCase);
        };

        RefreshBusinesses("local-default");
        packageCard.Children.Add(ActionButton("Save package", (_, _) =>
        {
            if (businessPicker.SelectedItem is not LocalBusiness selectedBusiness)
            {
                businessMessage.Text = "Select a business before saving a package.";
                return;
            }
            if (!decimal.TryParse(price.Input.Text, out var cost) || !int.TryParse(validity.Input.Text, out var minutes) || !int.TryParse(download.Input.Text, out var down) || !int.TryParse(upload.Input.Text, out var up) || !int.TryParse(maxDevices.Input.Text, out var devices))
            {
                businessMessage.Text = "Enter valid price, validity, speeds, and device limit.";
                return;
            }
            long? cap = null;
            if (!string.IsNullOrWhiteSpace(dataLimit.Input.Text))
            {
                if (!long.TryParse(dataLimit.Input.Text, out var megabytes) || megabytes < 1 || megabytes > long.MaxValue / 1_048_576)
                {
                    businessMessage.Text = "Data cap must be a positive number of MB.";
                    return;
                }
                cap = megabytes * 1_048_576;
            }
            try
            {
                var existingId = table.SelectedItem is object[] selectedRow && long.TryParse(selectedRow[0]?.ToString(), out var parsedId) ? parsedId : 0;
                Database.SaveBusinessPackage(new BusinessPackage(existingId, selectedBusiness.Id, name.Input.Text.Trim(), packageDescription.Input.Text.Trim(), cost, selectedBusiness.Currency, minutes, down, up, cap, devices, hotspotProfile.Input.Text.Trim(), string.IsNullOrWhiteSpace(routerAddress.Input.Text) ? null : routerAddress.Input.Text.Trim(), active.IsChecked == true));
                Database.AddEvent("Package", $"Saved package '{name.Input.Text.Trim()}' for business '{selectedBusiness.Name}'.");
                Database.QueueSyncEvent(Guid.NewGuid().ToString("N"), selectedBusiness.Id, "BusinessPackageUpserted", JsonSerializer.Serialize(new
                {
                    selectedBusiness.Id,
                    Name = name.Input.Text.Trim(),
                    Description = packageDescription.Input.Text.Trim(),
                    Price = cost,
                    Currency = selectedBusiness.Currency,
                    ValidityMinutes = minutes,
                    DownloadKbps = down,
                    UploadKbps = up,
                    DataLimitBytes = cap,
                    MaxDevices = devices,
                    HotspotProfile = hotspotProfile.Input.Text.Trim(),
                    RouterAddress = string.IsNullOrWhiteSpace(routerAddress.Input.Text) ? null : routerAddress.Input.Text.Trim(),
                    IsActive = active.IsChecked == true
                }));
                businessMessage.Text = "Saved to this business's local catalog. Not published, billed, or applied to a router.";
                RefreshPackages();
            }
            catch (Exception exception) { businessMessage.Text = exception.Message; }
        }));
        packageCard.Children.Add(ActionButton("Delete selected package", (_, _) =>
        {
            if (businessPicker.SelectedItem is not LocalBusiness selectedBusiness || table.SelectedItem is not object[] row || !long.TryParse(row[0]?.ToString(), out var id)) return;
            if (MessageBox.Show($"Delete '{row[1]}' from business '{selectedBusiness.Name}'?", "Confirm package deletion", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            Database.DeleteBusinessPackage(id, selectedBusiness.Id);
            Database.AddEvent("Package", $"Deleted package '{row[1]}' for business '{selectedBusiness.Name}'.");
            Database.QueueSyncEvent(Guid.NewGuid().ToString("N"), selectedBusiness.Id, "BusinessPackageDeleted", JsonSerializer.Serialize(new { PackageId = id, BusinessId = selectedBusiness.Id, Name = row[1]?.ToString() }));
            RefreshPackages();
        }));
        root.Children.Add(packageCard);
        return root;
    }

    private static FrameworkElement SecurityStatus()
    {
        var root = Root("Security & Firewall", "Windows firewall status and live RouterOS rule inventory. This view does not change security configuration.");
        root.Children.Add(RouterTableCard("RouterOS filter rules", new[] { "chain", "action", "src-address", "dst-address", "protocol", "comment", "disabled" }, session => session.ReadFirewallRulesAsync()));
        root.Children.Add(RouterTableCard("RouterOS NAT rules", new[] { "chain", "action", "src-address", "dst-address", "out-interface", "to-addresses", "disabled" }, session => session.ReadNatRulesAsync()));
        var card = Card("Windows firewall profiles");
        var output = new TextBox { IsReadOnly = true, AcceptsReturn = true, MinHeight = 210, TextWrapping = TextWrapping.Wrap, Padding = new Thickness(10) };
        card.Children.Add(output);
        card.Children.Add(ActionButton("Read firewall status", async (button, _) =>
        {
            button.IsEnabled = false;
            try
            {
                var start = new ProcessStartInfo("netsh", "advfirewall show allprofiles") { RedirectStandardOutput = true, UseShellExecute = false, CreateNoWindow = true };
                using var process = Process.Start(start)!;
                output.Text = await process.StandardOutput.ReadToEndAsync();
                await process.WaitForExitAsync();
                if (process.ExitCode != 0) output.Text += "\nnetsh exited with code " + process.ExitCode;
            }
            catch (Exception exception) { output.Text = exception.Message; }
            finally { button.IsEnabled = true; }
        }));
        root.Children.Add(card);
        return root;
    }

    private static FrameworkElement Logs()
    {
        var root = Root("Logs & Events", "Local audit events recorded by this application.");
        var card = Card("Recent activity");
        var table = MakeGrid(new[] { "Time", "Category", "Event" });
        foreach (var item in Database.GetEvents())
            table.Items.Add(new[] { item.OccurredAt.ToString("g"), item.Category, item.Message });
        card.Children.Add(table);
        root.Children.Add(card);
        root.Children.Add(RouterTableCard("RouterOS system log", new[] { "time", "topics", "message" }, session => session.ReadSystemLogsAsync()));
        return root;
    }

    private static FrameworkElement Backup()
    {
        var root = Root("Backup & Restore", "Create, verify, and restore the local SQLite database. RouterOS text exports and binary backup/restore have separate platform requirements.");
        var card = Card("Local application database");
        var status = Text($"Database: {Database.DatabasePath}");
        var selectedBackup = new TextBox { MinWidth = 340, Height = 34, Padding = new Thickness(8) };
        card.Children.Add(LabeledInput("Backup file", selectedBackup));
        card.Children.Add(status);
        card.Children.Add(ActionButton("Create database backup", (_, _) =>
        {
            try
            {
                var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "MATRIX Network Connector Backups");
                var target = Path.Combine(folder, $"matrix-network-{DateTime.Now:yyyyMMdd-HHmmssfff}.db");
                Database.CreateBackup(target);
                Database.VerifyBackup(target);
                selectedBackup.Text = target;
                Database.AddEvent("Backup", $"Created local database backup at {target}.");
                status.Text = $"Backup created and integrity verified: {target}";
            }
            catch (Exception exception) { status.Text = $"Backup failed: {exception.Message}"; }
        }));
        card.Children.Add(ActionButton("Choose backup file", (_, _) =>
        {
            var dialog = new Microsoft.Win32.OpenFileDialog { Filter = "SQLite database (*.db)|*.db|All files (*.*)|*.*", CheckFileExists = true };
            if (dialog.ShowDialog() == true) selectedBackup.Text = dialog.FileName;
        }));
        card.Children.Add(ActionButton("Verify selected backup", (_, _) =>
        {
            try
            {
                var result = Database.VerifyBackup(selectedBackup.Text.Trim());
                status.Text = $"SQLite integrity check: {result}. No restore performed.";
            }
            catch (Exception exception) { status.Text = $"Backup verification failed: {exception.Message}"; }
        }));
        card.Children.Add(ActionButton("Restore selected backup", (_, _) =>
        {
            if (MessageBox.Show("Restore will replace current local records with the selected database. A pre-restore safety snapshot will be created first. Continue?", "Confirm database restore", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            try
            {
                var emergencyBackup = Database.RestoreFromBackup(selectedBackup.Text.Trim());
                Database.AddEvent("Restore", $"Restored the local database from {selectedBackup.Text.Trim()} after verifying integrity.");
                status.Text = $"Restore completed. Pre-restore emergency backup: {emergencyBackup}";
            }
            catch (Exception exception) { status.Text = $"Restore failed: {exception.Message}"; }
        }));
        root.Children.Add(card);

        var routerCard = Card("RouterOS binary backups");
        var routerBackupName = new TextBox { Width = 220, Height = 34, Text = $"matrix-{DateTime.Now:yyyyMMdd-HHmmss}", Padding = new Thickness(8) };
        var routerBackupStatus = Text(_routerSession is null ? "Connect and authenticate to a RouterOS device first." : "Router backup files are stored on the selected router.");
        var routerBackupTable = MakeGrid(new[] { "File", "Type", "Size" });
        async Task RefreshRouterBackupsAsync()
        {
            routerBackupTable.Items.Clear();
            if (_routerSession is null) { routerBackupStatus.Text = "No live RouterOS session."; return; }
            try
            {
                foreach (var file in await _routerSession.ReadFilesAsync())
                    if ((file.GetValueOrDefault("name", "").EndsWith(".backup", StringComparison.OrdinalIgnoreCase)) || file.GetValueOrDefault("type", "").Contains("backup", StringComparison.OrdinalIgnoreCase))
                        routerBackupTable.Items.Add(new object[] { file.GetValueOrDefault("name", ""), file.GetValueOrDefault("type", "backup"), file.GetValueOrDefault("size", "—") });
                routerBackupStatus.Text = $"RouterOS returned {routerBackupTable.Items.Count} backup file(s).";
            }
            catch (Exception exception) { routerBackupStatus.Text = $"Could not inventory RouterOS backups: {exception.Message}"; }
        }
        routerCard.Children.Add(LabeledInput("Backup name", routerBackupName));
        routerCard.Children.Add(routerBackupStatus);
        routerCard.Children.Add(routerBackupTable);
        routerCard.Children.Add(new WrapPanel
        {
            Children =
            {
                ActionButton("Create RouterOS backup", async (button, _) =>
                {
                    if (_routerSession is null) { routerBackupStatus.Text = "Connect and authenticate to a RouterOS device first."; return; }
                    if (MessageBox.Show("Create a RouterOS binary backup on the currently authenticated router?", "Confirm RouterOS backup", MessageBoxButton.YesNo, MessageBoxImage.Question) != MessageBoxResult.Yes) return;
                    button.IsEnabled = false;
                    try
                    {
                        var export = await _routerSession.ExportConfigurationAsync();
                        await new ProtectedRouterBackupStore().SaveProtectedExportAsync(_routerSnapshot?.Identity ?? "connected-router", export);
                        var created = await _routerSession.CreateBinaryBackupAsync(routerBackupName.Text.Trim());
                        Database.AddEvent("RouterOS backup", $"Created and verified RouterOS backup '{created.GetValueOrDefault("name", routerBackupName.Text.Trim())}'.");
                        routerBackupStatus.Text = $"RouterOS verified binary backup '{created.GetValueOrDefault("name", routerBackupName.Text.Trim())}'.";
                        await RefreshRouterBackupsAsync();
                    }
                    catch (Exception exception) { routerBackupStatus.Text = $"RouterOS backup was not verified: {exception.Message}"; }
                    finally { button.IsEnabled = true; }
                }),
                ActionButton("Refresh backup inventory", async (_, _) => await RefreshRouterBackupsAsync()),
                ActionButton("Restore selected backup", async (button, _) =>
                {
                    if (_routerSession is null || routerBackupTable.SelectedItem is not object[] row) { routerBackupStatus.Text = "Connect to a router and select a RouterOS backup first."; return; }
                    if (MessageBox.Show($"Restore '{row[0]}' on the currently authenticated router? This is destructive, may reboot or disconnect the router, and can make the network unavailable.", "Confirm destructive RouterOS restore", MessageBoxButton.YesNo, MessageBoxImage.Stop) != MessageBoxResult.Yes) return;
                    button.IsEnabled = false;
                    try
                    {
                        await _routerSession.LoadBinaryBackupAsync(row[0]!.ToString()!);
                        routerBackupStatus.Text = $"Restore command was accepted by RouterOS. Connectivity and configuration will require verification after reboot.";
                        Database.AddEvent("RouterOS backup", $"Issued verified-backup restore command for '{row[0]}'. Restore read-back is device/reboot dependent.");
                    }
                    catch (Exception exception) { routerBackupStatus.Text = $"RouterOS restore was not issued or verified: {exception.Message}"; }
                    finally { button.IsEnabled = true; }
                })
            }
        });
        root.Children.Add(routerCard);
        return root;
    }

    private static FrameworkElement Synchronization()
    {
        var root = Root("MATRIX Synchronization", "Owner-authenticated MATRIX router pairing and the verified connector heartbeat/snapshot/command contract. Local events remain queued until a server acknowledgement is available.");
        var pairCard = Card("MATRIX router connector enrollment");
        var gateway = new TextBox { Width = 220, Height = 34, Text = "192.168.88.1", Padding = new Thickness(8) };
        var pairStatus = Text("Pair this RouterOS gateway with the authenticated MATRIX business.");
        pairCard.Children.Add(LabeledInput("Router gateway IPv4", gateway));
        pairCard.Children.Add(pairStatus);
        pairCard.Children.Add(ActionButton("Pair and bootstrap connector", async (button, _) =>
        {
            if (_ownerAuthClient is null) { pairStatus.Text = "Sign in to MATRIX before pairing a router."; return; }
            if (!IPAddress.TryParse(gateway.Text.Trim(), out var gatewayAddress) || gatewayAddress.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork)
            { pairStatus.Text = "Enter a valid IPv4 router gateway."; return; }
            button.IsEnabled = false;
            pairStatus.Text = "Creating a tenant-scoped MATRIX router pairing…";
            try
            {
                var paired = await _ownerAuthClient.PairRouterAsync(gatewayAddress.ToString());
                var baseAddress = new Uri(Environment.GetEnvironmentVariable("MATRIX_OWNER_API_BASE_URL") is string configured && !string.IsNullOrWhiteSpace(configured)
                    ? configured : "https://matrixx.co.ke/", UriKind.Absolute);
                var bootstrap = await MatrixConnectorWorker.BootstrapAsync(baseAddress, paired.AgentId, paired.SetupCode);
                var credentials = new MatrixConnectorCredentials(paired.RouterId, bootstrap.AgentId, bootstrap.EnrollmentToken);
                new MatrixConnectorCredentialStore().Save(credentials);
                StartConnectorWorker(credentials);
                Database.AddEvent("MATRIX synchronization", $"Paired and bootstrapped connector for router {gatewayAddress} in the authenticated business.");
                pairStatus.Text = $"Connector enrolled for router {gatewayAddress}. Heartbeats, snapshots and verified command acknowledgements will run in the background.";
            }
            catch (Exception exception) { pairStatus.Text = $"Connector pairing failed: {exception.Message}"; }
            finally { button.IsEnabled = true; }
        }));
        root.Children.Add(pairCard);

        var queueCard = Card("Local synchronization outbox");
        var queueStatus = Text("Refresh to view queued events.");
        var queueTable = MakeGrid(new[] { "Event ID", "Business", "Type", "Created", "Attempts", "State", "Last error" });
        void RefreshQueue()
        {
            queueTable.Items.Clear();
            var rows = Database.GetSyncOutbox();
            foreach (var item in rows)
                queueTable.Items.Add(new[] { item.EventId, item.BusinessId ?? "—", item.EventType, item.CreatedAt.ToString("g"), item.Attempts.ToString(), item.Status, item.LastError ?? "—" });
            queueStatus.Text = $"{rows.Count(row => row.Status == "Pending")} pending · {rows.Count(row => row.Status == "Delivered")} acknowledged · {rows.Count(row => row.Status == "Failed")} stopped after retry limit. No event has been uploaded by this app.";
        }
        queueCard.Children.Add(queueStatus);
        queueCard.Children.Add(queueTable);
        queueCard.Children.Add(ActionButton("Refresh queue", (_, _) => RefreshQueue()));
        RefreshQueue();
        root.Children.Add(queueCard);

        var card = Card("Unauthenticated endpoint reachability check");
        var endpoint = new TextBox { Text = "https://", MinWidth = 280, Height = 34, Padding = new Thickness(8), Margin = new Thickness(0, 4, 8, 8) };
        var result = Text("Not checked. This request does not authenticate or upload data.");
        card.Children.Add(LabeledInput("Base URL", endpoint));
        card.Children.Add(ActionButton("Check endpoint", async (button, _) =>
        {
            button.IsEnabled = false;
            try
            {
                if (!Uri.TryCreate(endpoint.Text, UriKind.Absolute, out var uri) || uri.Scheme != "https") throw new ArgumentException("Use a valid HTTPS endpoint.");
                using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
                using var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead);
                result.Text = $"Endpoint responded with HTTP {(int)response.StatusCode}. No authentication, synchronization, or payment verification was performed.";
            }
            catch (Exception exception) { result.Text = exception.Message; }
            finally { button.IsEnabled = true; }
        }));
        card.Children.Add(result);
        root.Children.Add(card);
        return root;
    }

    private static FrameworkElement MerchantPayments()
    {
        var root = Root("Merchant Payments", "Secure per-business payment configuration. No Daraja requests, callbacks, reconciliation, or hotspot access activation are performed by this local configuration page.");
        var card = Card("Merchant destination and provider settings");
        var store = new MerchantPaymentSettingsStore();
        var businesses = new ComboBox { Width = 260, Height = 34, DisplayMemberPath = "Name", ItemsSource = Database.GetBusinesses() };
        businesses.SelectedIndex = businesses.Items.Count > 0 ? 0 : -1;
        var method = new ComboBox { Width = 230, Height = 34, ItemsSource = Enum.GetValues<MerchantPaymentMethod>(), Margin = new Thickness(0, 4, 8, 8) };
        method.SelectedItem = MerchantPaymentMethod.ManualInstructions;
        var till = new TextBox { Width = 150, Height = 34, Padding = new Thickness(8) };
        var paybill = new TextBox { Width = 150, Height = 34, Padding = new Thickness(8) };
        var reference = new TextBox { Width = 180, Height = 34, Padding = new Thickness(8) };
        var shortcode = new TextBox { Width = 150, Height = 34, Padding = new Thickness(8) };
        var consumerKey = new TextBox { Width = 220, Height = 34, Padding = new Thickness(8) };
        var consumerSecret = new PasswordBox { Width = 220, Height = 34, Padding = new Thickness(8) };
        var passkey = new PasswordBox { Width = 220, Height = 34, Padding = new Thickness(8) };
        var callback = new TextBox { Width = 300, Height = 34, Padding = new Thickness(8) };
        var aggregator = new TextBox { Width = 220, Height = 34, Padding = new Thickness(8) };
        var readiness = Text("Select a business and payment method. Credentials are only stored encrypted; this does not contact a payment provider.");

        void LoadBusinessSettings()
        {
            if (businesses.SelectedItem is not LocalBusiness selectedBusiness) return;
            var settings = store.Load(selectedBusiness.Id);
            if (settings is null)
            {
                method.SelectedItem = MerchantPaymentMethod.ManualInstructions;
                till.Clear(); paybill.Clear(); reference.Clear(); shortcode.Clear(); consumerKey.Clear(); consumerSecret.Clear(); passkey.Clear(); callback.Clear(); aggregator.Clear();
                readiness.Text = "PENDING CONFIGURATION · No payment destination saved for this business.";
                return;
            }
            method.SelectedItem = settings.Method;
            till.Text = settings.TillNumber;
            paybill.Text = settings.PaybillNumber;
            reference.Text = settings.AccountReference;
            shortcode.Text = settings.Shortcode;
            consumerKey.Text = settings.ConsumerKey;
            consumerSecret.Password = settings.ConsumerSecret;
            passkey.Password = settings.Passkey;
            callback.Text = settings.CallbackUrl;
            aggregator.Text = settings.AggregatorName;
            readiness.Text = MerchantPaymentSettingsStore.GetReadiness(settings);
        }

        businesses.SelectionChanged += (_, _) => LoadBusinessSettings();
        card.Children.Add(LabeledInput("Business", businesses));
        card.Children.Add(LabeledInput("Payment method", method));
        var fields = new WrapPanel();
        fields.Children.Add(LabeledInput("M-PESA Till Number", till));
        fields.Children.Add(LabeledInput("M-PESA Paybill Number", paybill));
        fields.Children.Add(LabeledInput("Account reference", reference));
        fields.Children.Add(LabeledInput("Daraja shortcode", shortcode));
        fields.Children.Add(LabeledInput("Consumer key", consumerKey));
        fields.Children.Add(LabeledInput("Consumer secret", consumerSecret));
        fields.Children.Add(LabeledInput("Passkey", passkey));
        fields.Children.Add(LabeledInput("HTTPS callback URL", callback));
        fields.Children.Add(LabeledInput("Aggregator name (contract pending)", aggregator));
        card.Children.Add(fields);
        card.Children.Add(ActionButton("Save encrypted settings", (_, _) =>
        {
            if (businesses.SelectedItem is not LocalBusiness selectedBusiness || method.SelectedItem is not MerchantPaymentMethod selectedMethod)
            {
                readiness.Text = "Select a business and payment method first.";
                return;
            }
            try
            {
                var settings = new MerchantPaymentSettings(selectedBusiness.Id, selectedMethod, till.Text.Trim(), paybill.Text.Trim(), reference.Text.Trim(), shortcode.Text.Trim(), consumerKey.Text.Trim(), consumerSecret.Password, passkey.Password, callback.Text.Trim(), aggregator.Text.Trim(), DateTime.UtcNow);
                store.Save(settings);
                readiness.Text = MerchantPaymentSettingsStore.GetReadiness(settings);
                Database.AddEvent("Payment configuration", $"Saved encrypted payment settings for business '{selectedBusiness.Name}' using method {selectedMethod}.");
            }
            catch (Exception exception) { readiness.Text = $"Settings not saved: {exception.Message}"; }
        }));
        card.Children.Add(ActionButton("Remove saved settings", (_, _) =>
        {
            if (businesses.SelectedItem is not LocalBusiness selectedBusiness) return;
            if (MessageBox.Show($"Remove payment settings for '{selectedBusiness.Name}'?", "Confirm", MessageBoxButton.YesNo, MessageBoxImage.Warning) != MessageBoxResult.Yes) return;
            store.Delete(selectedBusiness.Id);
            LoadBusinessSettings();
            Database.AddEvent("Payment configuration", $"Removed payment settings for business '{selectedBusiness.Name}'.");
        }));
        card.Children.Add(readiness);
        root.Children.Add(card);
        if (businesses.SelectedIndex >= 0) LoadBusinessSettings();

        var ordersCard = Card("Payment orders and reconciliation");
        var packagePicker = new ComboBox { Width = 260, Height = 34, DisplayMemberPath = "Name", Margin = new Thickness(0, 4, 8, 8) };
        var customerId = new TextBox { Width = 190, Height = 34, Padding = new Thickness(8) };
        var routerId = new TextBox { Width = 190, Height = 34, Padding = new Thickness(8) };
        var instructions = Text("Select a business to view local packages and payment instructions.");
        var ledgerMessage = Text("Customer payment claims remain pending until independently verified by the provider.");
        var ledger = MakeGrid(new[] { "Transaction", "Customer", "Package", "Router", "Amount", "Currency", "State", "Provider reference", "Last update reason", "Created" });
        void RefreshLedger()
        {
            ledger.Items.Clear();
            if (businesses.SelectedItem is not LocalBusiness selectedBusiness) return;
            foreach (var order in Database.GetPaymentOrders(selectedBusiness.Id))
                ledger.Items.Add(new[] { order.TransactionId, order.CustomerId, order.PackageId, order.RouterId, order.Amount.ToString("0.00"), order.Currency, order.State.ToString(), order.ProviderReference ?? "—", order.LastReason, order.CreatedAt.ToString("g") });
        }
        void RefreshBusinessOrders()
        {
            if (businesses.SelectedItem is not LocalBusiness selectedBusiness) return;
            packagePicker.ItemsSource = Database.GetBusinessPackages(selectedBusiness.Id).Where(package => package.IsActive).ToArray();
            var paymentSettings = store.Load(selectedBusiness.Id);
            instructions.Text = paymentSettings is null
                ? "Payment instructions are not configured for this business."
                : paymentSettings.Method switch
                {
                    MerchantPaymentMethod.ManualInstructions => $"Manual payment · Till: {paymentSettings.TillNumber} · Paybill: {paymentSettings.PaybillNumber} · Account: {paymentSettings.AccountReference}. Payment still requires reconciliation.",
                    MerchantPaymentMethod.DarajaTill or MerchantPaymentMethod.DarajaPaybill => $"{MerchantPaymentSettingsStore.GetReadiness(paymentSettings)} No STK Push is enabled in this build.",
                    _ => MerchantPaymentSettingsStore.GetReadiness(paymentSettings)
                };
            RefreshLedger();
        }
        businesses.SelectionChanged += (_, _) =>
        {
            LoadBusinessSettings();
            RefreshBusinessOrders();
        };
        ordersCard.Children.Add(Text("Create a local order from an active package; this does not charge a customer or activate RouterOS access."));
        ordersCard.Children.Add(new WrapPanel
        {
            Children =
            {
                LabeledInput("Active package", packagePicker),
                LabeledInput("Customer ID", customerId),
                LabeledInput("Router ID", routerId)
            }
        });
        ordersCard.Children.Add(instructions);
        ordersCard.Children.Add(ActionButton("Create local payment order", (_, _) =>
        {
            if (businesses.SelectedItem is not LocalBusiness selectedBusiness || packagePicker.SelectedItem is not BusinessPackage selectedPackage || string.IsNullOrWhiteSpace(customerId.Text) || string.IsNullOrWhiteSpace(routerId.Text))
            {
                ledgerMessage.Text = "Select a business and active package, then enter customer and router IDs.";
                return;
            }
            var order = new PaymentOrder(Guid.NewGuid().ToString("N"), selectedBusiness.Id, customerId.Text.Trim(), selectedPackage.Id.ToString(), routerId.Text.Trim(), selectedPackage.Price, selectedPackage.Currency);
            try
            {
                Database.CreatePaymentOrder(order);
                Database.QueueSyncEvent(order.TransactionId, selectedBusiness.Id, "PaymentOrderCreated", JsonSerializer.Serialize(order));
                Database.AddEvent("Payment", $"Created local pending payment order {order.TransactionId} for business '{selectedBusiness.Name}'.");
                ledgerMessage.Text = "Local order created. No payment was requested or verified; internet access was not activated.";
                RefreshLedger();
            }
            catch (Exception exception) { ledgerMessage.Text = exception.Message; }
        }));
        ordersCard.Children.Add(ledger);
        ordersCard.Children.Add(ActionButton("I have paid · mark pending verification", (_, _) =>
        {
            if (ledger.SelectedItem is not object[] row || businesses.SelectedItem is not LocalBusiness selectedBusiness) return;
            var transactionId = row[0]?.ToString() ?? "";
            var customer = row[1]?.ToString() ?? "";
            if (!Database.RecordCustomerPaymentClaim(transactionId, customer))
            {
                ledgerMessage.Text = "Claim was not recorded. The order may already be verified, pending, or belong to another business/customer.";
                return;
            }
            Database.QueueSyncEvent($"claim-{transactionId}", selectedBusiness.Id, "CustomerPaymentClaimed", JsonSerializer.Serialize(new { TransactionId = transactionId, CustomerId = customer }));
            Database.AddEvent("Payment", $"Customer claim recorded as pending verification for transaction {transactionId}.");
            ledgerMessage.Text = "Claim recorded as PENDING VERIFICATION. This action never grants access.";
            RefreshLedger();
        }));
        ordersCard.Children.Add(ledgerMessage);
        if (businesses.SelectedIndex >= 0) RefreshBusinessOrders();
        root.Children.Add(ordersCard);
        return root;
    }

    private static FrameworkElement Settings()
    {
        var root = Root("Settings", "Local application information and storage location.");
        var card = Card("Application");
        var theme = new ComboBox { Width = 180, Height = 34, ItemsSource = new[] { "Light", "Dark" } };
        theme.SelectedItem = Database.GetPreference("theme") ?? "Light";
        theme.SelectionChanged += (_, _) =>
        {
            if (theme.SelectedItem is not string selected) return;
            Database.SetPreference("theme", selected);
            SetTheme(selected == "Dark");
        };
        card.Children.Add(LabeledInput("Appearance", theme));
        card.Children.Add(Text("MATRIX Network Connector · Windows WPF · Local mode"));
        card.Children.Add(Text($"Local data directory: {Path.GetDirectoryName(Database.DatabasePath)}"));
        card.Children.Add(Text("Credentials saved by router workflows are protected using Windows DPAPI for the current Windows user."));
        root.Children.Add(card);
        return root;
    }

    private static async Task ScanIntoAsync(TextBlock message)
    {
        message.Text = "Scanning local subnets…";
        var cancellation = new CancellationTokenSource();
        CancelActiveDiscoveryScan();
        _activeDiscoveryScan = cancellation;
        try
        {
            _lastHosts = await NetworkServices.ScanLocalNetworksAsync(cancellation.Token);
            Database.RecordDeviceObservations(_lastHosts);
            message.Text = $"Local scan complete: {_lastHosts.Count} responding hosts. Open Network Discovery for details.";
            Database.AddEvent("Discovery", $"Scanned local interfaces; found {_lastHosts.Count} responding hosts.");
        }
        catch (OperationCanceledException) { message.Text = "Network scan cancelled."; }
        catch (Exception exception) { message.Text = exception.Message; }
        finally
        {
            if (ReferenceEquals(_activeDiscoveryScan, cancellation)) _activeDiscoveryScan = null;
            cancellation.Dispose();
        }
    }

    private static StackPanel Root(string title, string description)
    {
        var root = new StackPanel { Margin = new Thickness(0, 0, 0, 4) };
        root.Children.Add(new TextBlock { Text = title, FontSize = 21, FontWeight = FontWeights.Bold, Foreground = Ink, Margin = new Thickness(4, 0, 4, 3), TextWrapping = TextWrapping.Wrap });
        root.Children.Add(new TextBlock { Text = description, FontSize = 11, Foreground = Muted, Margin = new Thickness(4, 0, 4, 14), TextWrapping = TextWrapping.Wrap });
        return root;
    }

    private static CardPanel Card(string title)
    {
        var card = new CardPanel();
        card.Children.Add(new TextBlock { Text = title, FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = Ink, Margin = new Thickness(0, 0, 0, 9), TextWrapping = TextWrapping.Wrap });
        return card;
    }

    private static CardPanel RouterTableCard(string title, string[] fields, Func<RouterOsApiClient, Task<IReadOnlyList<Dictionary<string, string>>>> query)
    {
        var card = Card(title);
        var status = Text(_routerSession is null ? "No live RouterOS session." : "Loading router data…");
        var table = MakeGrid(fields);
        var emptyState = BuildDashboardEmptyState("Router data unavailable", "Connect and authenticate to a RouterOS device to load this information.");
        async Task RefreshAsync()
        {
            if (_routerSession is null)
            {
                status.Text = "No live RouterOS session. Connect to a router to load this data.";
                table.Items.Clear();
                table.Visibility = Visibility.Collapsed;
                emptyState.Visibility = Visibility.Visible;
                if (emptyState is Border { Child: StackPanel content } && content.Children.OfType<TextBlock>().FirstOrDefault() is { } heading)
                    heading.Text = "Router disconnected";
                return;
            }
            status.Text = "Loading live data from RouterOS…";
            table.Visibility = Visibility.Collapsed;
            emptyState.Visibility = Visibility.Visible;
            if (emptyState is Border { Child: StackPanel loadingContent } && loadingContent.Children.OfType<TextBlock>().FirstOrDefault() is { } loadingHeading)
                loadingHeading.Text = "Loading live RouterOS data";
            try
            {
                var rows = await query(_routerSession);
                table.Items.Clear();
                foreach (var row in rows)
                    table.Items.Add(fields.Select(field => row.TryGetValue(field, out var value) ? value : "—").ToArray());
                if (rows.Count == 0)
                {
                    status.Text = $"Router returned no {title.ToLowerInvariant()} at {DateTime.Now:T}.";
                    if (emptyState is Border { Child: StackPanel noRowsContent } && noRowsContent.Children.OfType<TextBlock>().FirstOrDefault() is { } noRowsHeading)
                    {
                        noRowsHeading.Text = $"No {title.ToLowerInvariant()} returned";
                        if (noRowsContent.Children.OfType<TextBlock>().Skip(1).FirstOrDefault() is { } noRowsDescription)
                            noRowsDescription.Text = "The authenticated router returned an empty result for this read-only query.";
                    }
                }
                else
                {
                    status.Text = $"Router returned {rows.Count} row(s) at {DateTime.Now:T}. Read-only view.";
                    table.Visibility = Visibility.Visible;
                    emptyState.Visibility = Visibility.Collapsed;
                }
            }
            catch (Exception exception)
            {
                table.Items.Clear();
                status.Text = $"Router read failed: {exception.Message}";
                if (emptyState is Border { Child: StackPanel errorContent } && errorContent.Children.OfType<TextBlock>().FirstOrDefault() is { } errorHeading)
                {
                    errorHeading.Text = "Router query failed";
                    if (errorContent.Children.OfType<TextBlock>().Skip(1).FirstOrDefault() is { } errorDescription)
                        errorDescription.Text = exception.Message;
                }
            }
        }
        card.Loaded += async (_, _) => await RefreshAsync();
        card.Children.Add(status);
        card.Children.Add(emptyState);
        card.Children.Add(table);
        card.Children.Add(ActionButton("Refresh router data", async (_, _) => await RefreshAsync()));
        return card;
    }

    private static TextBlock Text(string text) => new() { Text = text, FontSize = 12, Foreground = Muted, Margin = new Thickness(0, 4, 0, 8), TextWrapping = TextWrapping.Wrap };

    private static Button ActionButton(string label, Action<Button, RoutedEventArgs> action)
    {
        var primary = IsPrimaryAction(label);
        var button = new Button
        {
            Content = label,
            Style = primary ? Application.Current?.MainWindow?.TryFindResource("PrimaryActionButton") as Style : CreateSecondaryActionButtonStyle(),
            Height = 34,
            Padding = new Thickness(12, 4, 12, 4),
            Margin = new Thickness(0, 4, 8, 4),
            FontSize = 11,
            FontWeight = FontWeights.SemiBold,
            Cursor = System.Windows.Input.Cursors.Hand,
            HorizontalAlignment = HorizontalAlignment.Left
        };
        button.Click += (sender, args) => action((Button)sender!, args);
        return button;
    }

    private static bool IsPrimaryAction(string label) =>
        label.StartsWith("Add ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Apply ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Calculate", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Connect", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Create ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Discover", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Generate", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Measure", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Register", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Restore ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Run ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Save ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Scan ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Send ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Start ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Test ", StringComparison.OrdinalIgnoreCase) ||
        label.StartsWith("Verify ", StringComparison.OrdinalIgnoreCase);

    private static Style CreateSecondaryActionButtonStyle()
    {
        var style = new Style(typeof(Button));
        style.Setters.Add(new Setter(Control.BackgroundProperty, Brushes.White));
        style.Setters.Add(new Setter(Control.ForegroundProperty, new SolidColorBrush(Color.FromRgb(16, 48, 69))));
        style.Setters.Add(new Setter(Control.BorderBrushProperty, new SolidColorBrush(Color.FromRgb(211, 222, 227))));
        style.Setters.Add(new Setter(Control.BorderThicknessProperty, new Thickness(1)));
        style.Setters.Add(new Setter(Control.CursorProperty, System.Windows.Input.Cursors.Hand));
        style.Triggers.Add(new Trigger
        {
            Property = Button.IsMouseOverProperty,
            Value = true,
            Setters =
            {
                new Setter(Control.BackgroundProperty, new SolidColorBrush(Color.FromRgb(238, 246, 246))),
                new Setter(Control.BorderBrushProperty, new SolidColorBrush(Color.FromRgb(143, 181, 185)))
            }
        });
        style.Triggers.Add(new Trigger
        {
            Property = Button.IsPressedProperty,
            Value = true,
            Setters = { new Setter(Control.BackgroundProperty, new SolidColorBrush(Color.FromRgb(224, 238, 238))) }
        });
        return style;
    }

    private static DataGrid MakeGrid(string[] columns)
    {
        var grid = new DataGrid
        {
            AutoGenerateColumns = false,
            IsReadOnly = true,
            CanUserAddRows = false,
            CanUserResizeColumns = true,
            CanUserSortColumns = true,
            SelectionMode = DataGridSelectionMode.Extended,
            SelectionUnit = DataGridSelectionUnit.FullRow,
            EnableRowVirtualization = true,
            EnableColumnVirtualization = true,
            RowHeight = 36,
            MinHeight = 120,
            MaxHeight = 430,
            Margin = new Thickness(0, 4, 0, 8),
            GridLinesVisibility = DataGridGridLinesVisibility.None,
            HeadersVisibility = DataGridHeadersVisibility.Column,
            RowHeaderWidth = 0,
            Foreground = Ink,
            BorderBrush = new SolidColorBrush(Color.FromRgb(220, 229, 233)),
            BorderThickness = new Thickness(1),
            HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
            AlternationCount = 2
        };
        grid.SetResourceReference(Control.BackgroundProperty, "SurfaceBackground");
        System.Windows.Controls.VirtualizingPanel.SetIsVirtualizing(grid, true);
        System.Windows.Controls.VirtualizingPanel.SetVirtualizationMode(grid, System.Windows.Controls.VirtualizationMode.Recycling);
        grid.RowStyle = new Style(typeof(DataGridRow));
        grid.RowStyle.Setters.Add(new Setter(Control.PaddingProperty, new Thickness(8, 2, 8, 2)));
        grid.RowStyle.Setters.Add(new Setter(Control.BorderBrushProperty, new SolidColorBrush(Color.FromRgb(232, 238, 241))));
        grid.RowStyle.Setters.Add(new Setter(Control.BorderThicknessProperty, new Thickness(0, 0, 0, 1)));
        grid.RowStyle.Setters.Add(new Setter(Control.BackgroundProperty, Brushes.White));
        grid.RowStyle.Setters.Add(new Setter(Control.ForegroundProperty, Ink));
        grid.RowStyle.Triggers.Add(new Trigger
        {
            Property = DataGridRow.IsMouseOverProperty,
            Value = true,
            Setters = { new Setter(Control.BackgroundProperty, new SolidColorBrush(Color.FromRgb(242, 247, 248))) }
        });
        grid.RowStyle.Triggers.Add(new Trigger
        {
            Property = DataGridRow.IsSelectedProperty,
            Value = true,
            Setters =
            {
                new Setter(Control.BackgroundProperty, new SolidColorBrush(Color.FromRgb(255, 242, 196))),
                new Setter(Control.ForegroundProperty, new SolidColorBrush(Color.FromRgb(16, 36, 61)))
            }
        });
        grid.CellStyle = new Style(typeof(DataGridCell));
        grid.CellStyle.Setters.Add(new Setter(Control.PaddingProperty, new Thickness(5, 0, 5, 0)));
        grid.CellStyle.Setters.Add(new Setter(Control.BorderThicknessProperty, new Thickness(0)));
        grid.ContextMenu = new ContextMenu();
        var search = new MenuItem { Header = "Search rows..." };
        search.Click += (_, _) => ShowGridSearch(grid);
        var clearSearch = new MenuItem { Header = "Clear search" };
        clearSearch.Click += (_, _) =>
        {
            grid.Items.Filter = null;
            grid.Items.Refresh();
        };
        var export = new MenuItem { Header = "Export visible rows to CSV..." };
        export.Click += (_, _) => ExportGridToCsv(grid);
        grid.ContextMenu.Items.Add(search);
        grid.ContextMenu.Items.Add(clearSearch);
        grid.ContextMenu.Items.Add(new Separator());
        grid.ContextMenu.Items.Add(export);
        grid.PreviewKeyDown += (_, args) =>
        {
            if (args.Key == System.Windows.Input.Key.F && System.Windows.Input.Keyboard.Modifiers.HasFlag(System.Windows.Input.ModifierKeys.Control))
            {
                args.Handled = true;
                ShowGridSearch(grid);
            }
        };
        foreach (var name in columns)
            grid.Columns.Add(new DataGridTextColumn { Header = name, Binding = new System.Windows.Data.Binding($"[{Array.IndexOf(columns, name)}]"), SortMemberPath = $"[{Array.IndexOf(columns, name)}]", MinWidth = Math.Min(110, Math.Max(76, name.Length * 7)), Width = new DataGridLength(1, DataGridLengthUnitType.Star) });
        return grid;
    }

    private static void ShowGridSearch(DataGrid grid)
    {
        var totalRows = grid.Items.Count;
        var input = new TextBox { Height = 34, Margin = new Thickness(0, 4, 0, 8), Padding = new Thickness(8) };
        var status = Text("Search every visible row value.");
        var dialog = new Window
        {
            Title = "Search table",
            Width = 380,
            Height = 165,
            ResizeMode = ResizeMode.NoResize,
            WindowStartupLocation = WindowStartupLocation.CenterOwner,
            Owner = Application.Current?.MainWindow,
            Content = new StackPanel { Margin = new Thickness(16), Children = { new TextBlock { Text = "Filter rows", FontWeight = FontWeights.SemiBold, Foreground = Ink }, input, status } }
        };
        input.TextChanged += (_, _) =>
        {
            var query = input.Text.Trim();
            grid.Items.Filter = string.IsNullOrEmpty(query) ? null : item => RowValues(item).Any(value => value.Contains(query, StringComparison.OrdinalIgnoreCase));
            grid.Items.Refresh();
            status.Text = $"Showing {grid.Items.Count} of {totalRows} row(s).";
        };
        input.PreviewKeyDown += (_, args) =>
        {
            if (args.Key == System.Windows.Input.Key.Enter)
            {
                args.Handled = true;
                dialog.Close();
            }
            else if (args.Key == System.Windows.Input.Key.Escape)
            {
                grid.Items.Filter = null;
                grid.Items.Refresh();
                dialog.Close();
            }
        };
        dialog.Loaded += (_, _) => input.Focus();
        dialog.ShowDialog();
    }

    private static IEnumerable<string> RowValues(object? item) => item switch
    {
        object?[] values => values.Select(value => Convert.ToString(value, System.Globalization.CultureInfo.CurrentCulture) ?? ""),
        IEnumerable<string> values => values,
        _ => new[] { Convert.ToString(item, System.Globalization.CultureInfo.CurrentCulture) ?? "" }
    };

    private static void ExportGridToCsv(DataGrid grid)
    {
        var dialog = new Microsoft.Win32.SaveFileDialog
        {
            Filter = "CSV file (*.csv)|*.csv",
            AddExtension = true,
            DefaultExt = ".csv",
            FileName = "matrix-export.csv"
        };
        if (dialog.ShowDialog(Application.Current?.MainWindow) != true) return;
        var columns = grid.Columns.Where(column => column.Visibility == Visibility.Visible).OrderBy(column => column.DisplayIndex).ToArray();
        static string Escape(string value) => $"\"{value.Replace("\"", "\"\"", StringComparison.Ordinal)}\"";
        var lines = new List<string> { string.Join(",", columns.Select(column => Escape(Convert.ToString(column.Header, System.Globalization.CultureInfo.CurrentCulture) ?? ""))) };
        foreach (var item in grid.Items)
        {
            var values = RowValues(item).ToArray();
            lines.Add(string.Join(",", columns.Select(column =>
            {
                var path = (column as DataGridBoundColumn)?.Binding is System.Windows.Data.Binding binding ? binding.Path.Path : "";
                var index = int.TryParse(path.Trim('[', ']'), out var parsedIndex) ? parsedIndex : -1;
                return Escape(index >= 0 && index < values.Length ? values[index] : "");
            })));
        }
        File.WriteAllLines(dialog.FileName, lines, new System.Text.UTF8Encoding(encoderShouldEmitUTF8Identifier: true));
    }

    private static Border Metric(string label, string value, string note, string color)
    {
        var border = new Border { BorderBrush = new SolidColorBrush(Color.FromRgb(229, 233, 241)), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(8), Padding = new Thickness(14), Margin = new Thickness(0, 0, 10, 0) };
        border.SetResourceReference(Border.BackgroundProperty, "SurfaceBackground");
        var content = new StackPanel();
        content.Children.Add(new TextBlock { Text = label, FontSize = 11, Foreground = Muted, TextWrapping = TextWrapping.Wrap });
        content.Children.Add(new TextBlock { Text = value, FontSize = 23, FontWeight = FontWeights.Bold, Foreground = new BrushConverter().ConvertFromString(color) as Brush, Margin = new Thickness(0, 5, 0, 2) });
        content.Children.Add(new TextBlock { Text = note, FontSize = 9, Foreground = Muted, TextWrapping = TextWrapping.Wrap });
        border.Child = content;
        return border;
    }

    private static StackPanel LabeledInput(string label, Control input)
    {
        var panel = new StackPanel { Margin = new Thickness(0, 2, 8, 4) };
        var labelControl = new TextBlock { Text = label, FontSize = 10, FontWeight = FontWeights.SemiBold, Foreground = Muted, Margin = new Thickness(0, 0, 0, 4), TextWrapping = TextWrapping.Wrap };
        AutomationProperties.SetLabeledBy(input, labelControl);
        input.HorizontalAlignment = HorizontalAlignment.Left;
        input.FontSize = 12;
        input.Foreground = Ink;
        input.BorderBrush = new SolidColorBrush(Color.FromRgb(205, 217, 222));
        input.BorderThickness = new Thickness(1);
        if (input.Height > 0 && input.Height < 34) input.Height = 34;
        if (input is TextBox textBox)
        {
            textBox.Background = Brushes.White;
            if (textBox.Padding == new Thickness()) textBox.Padding = new Thickness(8, 5, 8, 5);
        }
        else if (input is PasswordBox passwordBox)
        {
            passwordBox.Background = Brushes.White;
            if (passwordBox.Padding == new Thickness()) passwordBox.Padding = new Thickness(8, 5, 8, 5);
        }
        else if (input is ComboBox comboBox)
        {
            comboBox.Background = Brushes.White;
            comboBox.MinWidth = Math.Max(comboBox.MinWidth, 120);
        }
        panel.Children.Add(labelControl);
        panel.Children.Add(input);
        return panel;
    }

    private static (WrapPanel Panel, TextBox First, TextBox Second) FieldRow(string firstLabel, string firstDefault, string secondLabel, string secondDefault)
    {
        var panel = new WrapPanel();
        var first = new TextBox { Text = firstDefault, Width = 180, Height = 32, Padding = new Thickness(8, 6, 8, 6) };
        var second = new TextBox { Text = secondDefault, Width = 100, Height = 32, Padding = new Thickness(8, 6, 8, 6) };
        panel.Children.Add(LabeledInput(firstLabel, first)); panel.Children.Add(LabeledInput(secondLabel, second));
        return (panel, first, second);
    }

    private static (StackPanel Container, TextBox Input) NewField(string label, double width, string initial)
    {
        var input = new TextBox { Text = initial, Width = width, Height = 32, Padding = new Thickness(7, 5, 7, 5) };
        return (LabeledInput(label, input), input);
    }

    private static string FormatBytes(long value)
    {
        var units = new[] { "B", "KB", "MB", "GB", "TB" };
        var number = (double)value;
        var unit = 0;
        while (number >= 1024 && unit < units.Length - 1) { number /= 1024; unit++; }
        return $"{number:0.##} {units[unit]}";
    }

    private sealed class CardPanel : Border
    {
        private readonly StackPanel _content = new();

        public CardPanel()
        {
            Child = _content;
            SetResourceReference(BackgroundProperty, "SurfaceBackground");
            BorderBrush = new SolidColorBrush(Color.FromRgb(224, 232, 235));
            BorderThickness = new Thickness(1);
            CornerRadius = new CornerRadius(10);
            Padding = new Thickness(16);
            Margin = new Thickness(0, 0, 0, 14);
            Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 9, ShadowDepth = 1, Opacity = 0.045, Color = Colors.Black };
        }

        public UIElementCollection Children => _content.Children;
    }
}