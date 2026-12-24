using System.Windows;
using System.Windows.Controls;
using MATRIX.Desktop;
using MATRIX.Desktop.Services;
using MATRIX.Desktop.Views;

namespace MATRIX.Network.Tests;

public sealed class NavigationTests
{
    [Fact]
    public void EverySupportedNavigationPageCanBeConstructedOnStaThread()
    {
        Exception? failure = null;
        var thread = new Thread(() =>
        {
            try
            {
                foreach (var route in PageFactory.SupportedPages)
                    Assert.NotNull(PageFactory.Create(route));
            }
            catch (Exception exception)
            {
                failure = exception;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();

        Assert.Null(failure);
    }

    [Fact]
    public void UnknownNavigationRouteIsRejected()
    {
        var exception = Assert.Throws<ArgumentOutOfRangeException>(() => PageFactory.Create("Not a module"));

        Assert.Contains("Unknown MATRIX navigation route", exception.Message);
    }

    [Fact]
    public void OwnerLoginPasswordVisibilityTogglePreservesThePassword()
    {
        Exception? failure = null;
        var thread = new Thread(() =>
        {
            try
            {
                using var authClient = new MatrixOwnerAuthClient(new Uri("https://matrixx.example/"));
                var window = new OwnerLoginWindow(authClient);
                var password = (PasswordBox)window.FindName("PasswordInput");
                var visiblePassword = (TextBox)window.FindName("VisiblePasswordInput");
                var toggle = (Button)window.FindName("PasswordVisibilityButton");
                password.Password = "matrix-test-password";

                toggle.RaiseEvent(new RoutedEventArgs(Button.ClickEvent, toggle));
                Assert.Equal(Visibility.Visible, visiblePassword.Visibility);
                Assert.Equal("matrix-test-password", visiblePassword.Text);

                visiblePassword.Text = "updated-password";
                toggle.RaiseEvent(new RoutedEventArgs(Button.ClickEvent, toggle));
                Assert.Equal(Visibility.Collapsed, visiblePassword.Visibility);
                Assert.Equal("updated-password", password.Password);
            }
            catch (Exception exception)
            {
                failure = exception;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();

        Assert.Null(failure);
    }

    [Fact]
    public void DiscoveryTablesProvideSortingSelectionSearchAndCsvExport()
    {
        Exception? failure = null;
        bool supportsSorting = false;
        DataGridSelectionMode selectionMode = DataGridSelectionMode.Single;
        double rowHeight = 0;
        string[] menuItems = Array.Empty<string>();
        var thread = new Thread(() =>
        {
            try
            {
                var page = PageFactory.Create("Network Discovery");
            var grid = Descendants(page).OfType<DataGrid>().FirstOrDefault() ?? throw new InvalidOperationException("Discovery table was not constructed.");
            supportsSorting = grid.CanUserSortColumns;
            selectionMode = grid.SelectionMode;
            rowHeight = grid.RowHeight;
            menuItems = grid.ContextMenu.Items.OfType<MenuItem>().Select(item => item.Header?.ToString() ?? "").ToArray();
            }
            catch (Exception exception)
            {
                failure = exception;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();

        Assert.Null(failure);
        Assert.True(supportsSorting);
        Assert.Equal(DataGridSelectionMode.Extended, selectionMode);
        Assert.Equal(36, rowHeight);
        Assert.Contains("Search rows...", menuItems);
        Assert.Contains("Export visible rows to CSV...", menuItems);
    }

    [Fact]
    public void DashboardContainsNocSectionsAndKeepsExistingBannerContent()
    {
        string[] visibleText = Array.Empty<string>();
        Exception? failure = null;
        var thread = new Thread(() =>
        {
            try
            {
                var dashboard = PageFactory.Create("Dashboard");
                visibleText = Descendants(dashboard).SelectMany(element => element switch
                {
                    TextBlock textBlock => new[] { textBlock.Text },
                    Button button when button.Content is string content => new[] { content },
                    _ => Array.Empty<string>()
                }).ToArray();
            }
            catch (Exception exception)
            {
                failure = exception;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();

        Assert.Null(failure);
        Assert.Contains("Your network, in view.", visibleText);
        Assert.Contains("NETWORK STATUS", visibleText);
        Assert.Contains("INTERNET STATUS", visibleText);
        Assert.Contains("ACTIVE ADAPTERS", visibleText);
        Assert.Contains("DISCOVERED DEVICES", visibleText);
        Assert.Contains("REGISTERED ROUTERS", visibleText);
        Assert.Contains("NETWORK HEALTH", visibleText);
        Assert.Contains("Network Traffic", visibleText);
        Assert.Contains("Internet Connectivity", visibleText);
        Assert.Contains("Router monitoring", visibleText);
        Assert.Contains("Recent network events", visibleText);
        Assert.Contains("Network alerts", visibleText);
        Assert.Contains("Discover Network", visibleText);
        Assert.Contains("Run Diagnostics", visibleText);
        Assert.Contains("Internet Speed Test", visibleText);
    }

    [Fact]
    public void NetworkToolsProvidesAuthorizedCancellablePortScanning()
    {
        string[] buttonLabels = Array.Empty<string>();
        string[] inputLabels = Array.Empty<string>();
        Exception? failure = null;
        var thread = new Thread(() =>
        {
            try
            {
                var tools = PageFactory.Create("Network Tools");
                buttonLabels = Descendants(tools).OfType<Button>().Select(button => button.Content?.ToString() ?? "").ToArray();
                inputLabels = Descendants(tools).OfType<TextBlock>().Select(text => text.Text).ToArray();
            }
            catch (Exception exception)
            {
                failure = exception;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();

        Assert.Null(failure);
        Assert.Contains("Scan authorized TCP range", buttonLabels);
        Assert.Contains("Cancel scan", buttonLabels);
        Assert.Contains("Authorized TCP port scan", inputLabels);
    }

    [Fact]
    public void HotspotPageExposesRouterBackedUserAndSessionActions()
    {
        string[] buttonLabels = Array.Empty<string>();
        Exception? failure = null;
        var thread = new Thread(() =>
        {
            try
            {
                var page = PageFactory.Create("Hotspot Management");
                buttonLabels = Descendants(page).OfType<Button>().Select(button => button.Content?.ToString() ?? "").ToArray();
            }
            catch (Exception exception)
            {
                failure = exception;
            }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();

        Assert.Null(failure);
        Assert.Contains("Create hotspot user", buttonLabels);
        Assert.Contains("Enable/disable selected", buttonLabels);
        Assert.Contains("Disconnect selected session", buttonLabels);
    }

    private static IEnumerable<DependencyObject> Descendants(DependencyObject root)
    {
        yield return root;
        foreach (var child in LogicalTreeHelper.GetChildren(root).OfType<DependencyObject>())
        foreach (var descendant in Descendants(child))
            yield return descendant;
    }
}