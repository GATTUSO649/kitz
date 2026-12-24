using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.ComponentModel;
using MATRIX.Desktop.Services;
using MATRIX.Desktop.Views;

namespace MATRIX.Desktop;

/// <summary>
/// Interaction logic for MainWindow.xaml
/// </summary>
public partial class MainWindow : Window
{
    private bool _isCollapsed;
    private bool _savedSidebarPreference;
    private bool _autoCollapsed;
    private readonly LocalDatabase _database = new();
    private readonly MatrixOwnerAuthClient _ownerAuthClient;
    private readonly System.Windows.Threading.DispatcherTimer _notificationRefreshTimer = new() { Interval = TimeSpan.FromSeconds(2) };
    private long _notificationReadThroughEventId;
    private bool _allowCloseAfterSignOut;

    public MainWindow(MatrixOwnerAuthClient ownerAuthClient, MatrixOwnerSession ownerSession)
    {
        _ownerAuthClient = ownerAuthClient;
        PageFactory.SetOwnerAuthClient(ownerAuthClient);
        InitializeComponent();
        Application.Current.MainWindow = this;
        LocalStatus.Text = $" MATRIX · {ownerSession.Name}";
        LocalStatus.ToolTip = $"Signed in as {ownerSession.Email}";
        InitializeNotificationWatermark();
        _notificationRefreshTimer.Tick += (_, _) => RefreshNotificationBadge();
        Loaded += (_, _) => _notificationRefreshTimer.Start();
        Closed += (_, _) => _notificationRefreshTimer.Stop();
        Closed += (_, _) => PageFactory.CancelActiveDiscoveryScan();
        Closed += async (_, _) => await PageFactory.CloseRouterSessionAsync();
        Closing += SignOutBeforeClose;
        var savedSidebarPreference = _database.GetPreference("sidebar.collapsed");
        PageFactory.SetTheme(string.Equals(_database.GetPreference("theme"), "Dark", StringComparison.OrdinalIgnoreCase));
        _savedSidebarPreference = string.Equals(savedSidebarPreference, "true", StringComparison.OrdinalIgnoreCase);
        if (string.Equals(savedSidebarPreference, "true", StringComparison.OrdinalIgnoreCase))
            SetSidebarCollapsed(true, persist: false);
        SizeChanged += (_, args) =>
        {
            var compactHeader = args.NewSize.Width < 820;
            HeaderLogo.Width = compactHeader ? 118 : 150;
            HeaderBrandDivider.Margin = compactHeader ? new Thickness(14, 0, 10, 0) : new Thickness(24, 0, 16, 0);
            HeaderTitle.Text = compactHeader ? "NETWORK CONNECTOR" : "MATRIX NETWORK CONNECTOR";
            if (args.NewSize.Width < 1020 && !_isCollapsed)
                SetSidebarCollapsed(true, persist: false, automatic: true);
            else if (args.NewSize.Width >= 1080 && _autoCollapsed)
                SetSidebarCollapsed(_savedSidebarPreference, persist: false);
        };
        Navigate("Dashboard");
    }

    private void Navigate_Click(object sender, RoutedEventArgs e)
    {
        if (sender is Button { Tag: string page })
            Navigate(page);
    }

    private void Notifications_Click(object sender, RoutedEventArgs e)
    {
        try
        {
            _notificationReadThroughEventId = _database.GetLatestEventId();
            _database.SetPreference("notifications.lastReadEventId", _notificationReadThroughEventId.ToString(System.Globalization.CultureInfo.InvariantCulture));
            RefreshNotificationBadge();
        }
        catch (Exception exception)
        {
            NotificationsButton.ToolTip = $"Could not update notification state: {exception.Message}";
        }
        Navigate("Logs & Events");
    }

    private void InitializeNotificationWatermark()
    {
        var latestEventId = _database.GetLatestEventId();
        var savedValue = _database.GetPreference("notifications.lastReadEventId");
        if (long.TryParse(savedValue, System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out var savedWatermark))
            _notificationReadThroughEventId = Math.Clamp(savedWatermark, 0, latestEventId);
        else
        {
            _notificationReadThroughEventId = latestEventId;
            _database.SetPreference("notifications.lastReadEventId", latestEventId.ToString(System.Globalization.CultureInfo.InvariantCulture));
        }
        RefreshNotificationBadge();
    }

    private void RefreshNotificationBadge()
    {
        try
        {
            var unreadCount = _database.GetEventCountAfter(_notificationReadThroughEventId);
            NotificationBadge.Width = unreadCount > 9 ? 25 : 16;
            NotificationBadge.Visibility = unreadCount > 0 ? Visibility.Visible : Visibility.Collapsed;
            NotificationBadgeText.Text = unreadCount > 99 ? "99+" : unreadCount.ToString(System.Globalization.CultureInfo.InvariantCulture);
            NotificationsButton.ToolTip = unreadCount switch
            {
                0 => "No new notifications. Open logs and events.",
                1 => "1 new notification. Open logs and events.",
                _ => $"{unreadCount} new notifications. Open logs and events."
            };
        }
        catch (Exception exception)
        {
            NotificationBadge.Visibility = Visibility.Collapsed;
            NotificationsButton.ToolTip = $"Notifications unavailable: {exception.Message}";
        }
    }
    private void Account_Click(object sender, RoutedEventArgs e)
    {
        if (MessageBox.Show("Sign out of your MATRIX account and close the Network Connector?", "Sign out", MessageBoxButton.YesNo, MessageBoxImage.Question) == MessageBoxResult.Yes)
            Close();
    }

    private async void SignOutBeforeClose(object? sender, CancelEventArgs e)
    {
        if (_allowCloseAfterSignOut)
            return;

        e.Cancel = true;
        _allowCloseAfterSignOut = true;
        IsEnabled = false;
        try
        {
            await _ownerAuthClient.LogoutAsync();
        }
        catch (Exception)
        {
            MessageBox.Show("MATRIX could not confirm sign-out. The server session may remain active until it expires.", "Sign-out unavailable", MessageBoxButton.OK, MessageBoxImage.Warning);
        }
        finally
        {
            _ownerAuthClient.Dispose();
            Close();
        }
    }

    private void Navigate(string page)
    {
        PageFactory.CancelActiveDiscoveryScan();
        CurrentPageText.Text = page;
        PageHost.Content = PageFactory.Create(page);
        foreach (var button in FindVisualChildren<Button>(NavigationItems))
        {
            var isActive = Equals(button.Tag, page);
            button.Background = isActive ? new SolidColorBrush(Color.FromRgb(244, 181, 29)) : Brushes.Transparent;
            button.Foreground = isActive ? new SolidColorBrush(Color.FromRgb(16, 36, 61)) : new SolidColorBrush(Color.FromRgb(235, 242, 247));
        }
    }

            public void NavigateFromTool(string page) => Navigate(page);

    private void Collapse_Click(object sender, RoutedEventArgs e) => SetSidebarCollapsed(!_isCollapsed);
    private void CollapseIcon_Click(object sender, System.Windows.Input.MouseButtonEventArgs e) => SetSidebarCollapsed(!_isCollapsed);

    private void SetSidebarCollapsed(bool collapsed, bool persist = true, bool automatic = false)
    {
        _isCollapsed = collapsed;
        _autoCollapsed = automatic;
        SidebarColumn.Width = new GridLength(collapsed ? 68 : 232);
        SidebarSectionHeading.Visibility = collapsed ? Visibility.Collapsed : Visibility.Visible;
        if (persist)
        {
            _savedSidebarPreference = collapsed;
            _autoCollapsed = false;
            _database.SetPreference("sidebar.collapsed", collapsed ? "true" : "false");
        }
        foreach (var button in FindVisualChildren<Button>(NavigationItems))
        {
            if (button.Content is not StackPanel stack)
                continue;
            foreach (var child in stack.Children.OfType<TextBlock>().Skip(1))
                child.Visibility = collapsed ? Visibility.Collapsed : Visibility.Visible;
            button.HorizontalContentAlignment = collapsed ? HorizontalAlignment.Center : HorizontalAlignment.Left;
            button.ToolTip = collapsed ? button.Tag?.ToString() : null;
        }
        foreach (var text in FindVisualChildren<TextBlock>(NavigationItems).Where(text => Equals(text.Tag, "SectionHeading")))
            text.Visibility = collapsed ? Visibility.Collapsed : Visibility.Visible;
        SidebarFooter.Visibility = collapsed ? Visibility.Collapsed : Visibility.Visible;
        LocalStatus.Visibility = collapsed ? Visibility.Collapsed : Visibility.Visible;
    }

    private static IEnumerable<T> FindVisualChildren<T>(DependencyObject root) where T : DependencyObject
    {
        for (var index = 0; index < VisualTreeHelper.GetChildrenCount(root); index++)
        {
            var child = VisualTreeHelper.GetChild(root, index);
            if (child is T match)
                yield return match;
            foreach (var descendant in FindVisualChildren<T>(child))
                yield return descendant;
        }
    }

    private void TitleBar_MouseLeftButtonDown(object sender, System.Windows.Input.MouseButtonEventArgs e)
    {
        if (e.ClickCount == 2)
            ToggleMaximize();
        else if (e.LeftButton == System.Windows.Input.MouseButtonState.Pressed)
            DragMove();
    }

    private void Minimize_Click(object sender, RoutedEventArgs e) => WindowState = WindowState.Minimized;
    private void Maximize_Click(object sender, RoutedEventArgs e) => ToggleMaximize();
    private void Close_Click(object sender, RoutedEventArgs e) => Close();

    private void ToggleMaximize() => WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
}