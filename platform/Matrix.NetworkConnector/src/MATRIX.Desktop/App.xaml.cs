using System.Windows;
using System.Windows.Threading;
using System.IO;
using MATRIX.Desktop.Services;
using MATRIX.Desktop.Views;

namespace MATRIX.Desktop;

/// <summary>
/// Interaction logic for App.xaml
/// </summary>
public partial class App : Application
{
    private MonitoringWorker? _monitoringWorker;

	public App()
	{
		DispatcherUnhandledException += (_, args) =>
		{
			WriteStartupError(args.Exception);
			MessageBox.Show($"MATRIX Network Connector encountered an error:\n{args.Exception.Message}", "Application error", MessageBoxButton.OK, MessageBoxImage.Error);
			args.Handled = true;
		};
		AppDomain.CurrentDomain.UnhandledException += (_, args) =>
		{
			if (args.ExceptionObject is Exception exception)
				WriteStartupError(exception);
		};
	}

	protected override void OnStartup(StartupEventArgs e)
	{
		base.OnStartup(e);
		ShutdownMode = ShutdownMode.OnExplicitShutdown;
		var authClient = new MatrixOwnerAuthClient();
		var loginWindow = new OwnerLoginWindow(authClient);
		if (loginWindow.ShowDialog() != true || loginWindow.Session is null)
		{
			authClient.Dispose();
			Shutdown();
			return;
		}

		var mainWindow = new MainWindow(authClient, loginWindow.Session);
		MainWindow = mainWindow;
		ShutdownMode = ShutdownMode.OnMainWindowClose;
        _monitoringWorker = new MonitoringWorker(new LocalDatabase());
        var connectorCredentials = new MatrixConnectorCredentialStore().Load();
        if (connectorCredentials is not null)
        {
            PageFactory.StartConnectorWorker(connectorCredentials);
        }
		mainWindow.Show();
	}

    protected override async void OnExit(ExitEventArgs e)
    {
        await PageFactory.CloseApplicationServicesAsync();
        if (_monitoringWorker is not null)
            await _monitoringWorker.DisposeAsync();
        base.OnExit(e);
    }

	private static void WriteStartupError(Exception exception)
	{
		try
		{
			var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MATRIX", "NetworkConnector");
			Directory.CreateDirectory(folder);
			File.AppendAllText(Path.Combine(folder, "application-errors.log"), $"{DateTimeOffset.Now:O}\n{exception}\n\n");
		}
		catch { }
	}
}

