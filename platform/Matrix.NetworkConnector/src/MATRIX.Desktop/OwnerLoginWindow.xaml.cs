using System.IO;
using System.Net;
using System.Net.Http;
using System.Windows;
using System.Windows.Automation;
using MATRIX.Desktop.Services;

namespace MATRIX.Desktop;

public partial class OwnerLoginWindow : Window
{
    private readonly MatrixOwnerAuthClient _authClient;
    private bool _passwordVisible;

    public OwnerLoginWindow(MatrixOwnerAuthClient authClient)
    {
        _authClient = authClient;
        InitializeComponent();
        Loaded += (_, _) => EmailInput.Focus();
    }

    public MatrixOwnerSession? Session { get; private set; }

    private void TogglePasswordVisibility_Click(object sender, RoutedEventArgs e)
    {
        if (_passwordVisible)
        {
            PasswordInput.Password = VisiblePasswordInput.Text;
            VisiblePasswordInput.Visibility = Visibility.Collapsed;
            PasswordInput.Visibility = Visibility.Visible;
            PasswordVisibilityButton.Content = "Show";
            PasswordVisibilityButton.ToolTip = "Show password";
            PasswordVisibilityButton.SetValue(AutomationProperties.NameProperty, "Show password");
            _passwordVisible = false;
            return;
        }

        VisiblePasswordInput.Text = PasswordInput.Password;
        VisiblePasswordInput.Visibility = Visibility.Visible;
        PasswordInput.Visibility = Visibility.Collapsed;
        VisiblePasswordInput.CaretIndex = VisiblePasswordInput.Text.Length;
        PasswordVisibilityButton.Content = "Hide";
        PasswordVisibilityButton.ToolTip = "Hide password";
        PasswordVisibilityButton.SetValue(AutomationProperties.NameProperty, "Hide password");
        _passwordVisible = true;
    }

    private async void SignIn_Click(object sender, RoutedEventArgs e)
    {
        var email = EmailInput.Text.Trim();
        var password = _passwordVisible ? VisiblePasswordInput.Text : PasswordInput.Password;
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(password))
        {
            StatusText.Text = "Enter your MATRIX email and password.";
            return;
        }

        SignInButton.IsEnabled = false;
        StatusText.Foreground = System.Windows.Media.Brushes.DimGray;
        StatusText.Text = "Verifying your MATRIX account…";
        try
        {
            Session = await _authClient.LoginAsync(email, password);
            DialogResult = true;
        }
        catch (MatrixOwnerAuthenticationException exception)
        {
            StatusText.Foreground = System.Windows.Media.Brushes.Firebrick;
            StatusText.Text = exception.Message;
        }
        catch (HttpRequestException)
        {
            StatusText.Foreground = System.Windows.Media.Brushes.Firebrick;
            StatusText.Text = "Could not reach MATRIX Owner Portal. Check your internet connection and try again.";
        }
        catch (OperationCanceledException)
        {
            StatusText.Foreground = System.Windows.Media.Brushes.Firebrick;
            StatusText.Text = "MATRIX sign-in timed out. Try again when the service is reachable.";
        }
        catch (InvalidDataException)
        {
            StatusText.Foreground = System.Windows.Media.Brushes.Firebrick;
            StatusText.Text = "MATRIX returned an invalid session. Sign in again or contact support.";
        }
        finally
        {
            if (DialogResult != true)
                SignInButton.IsEnabled = true;
        }
    }
}