using System.Net.Http.Json;
using System.Text.Json;

namespace MATRIX.Desktop.Services;

public sealed record MatrixPaymentInitiation(string PaymentId, string DisplayReference, string Status, string Message);

public sealed class MatrixPaymentClient : IDisposable
{
    private readonly HttpClient _http;

    public MatrixPaymentClient(Uri baseAddress, HttpMessageHandler? handler = null)
    {
        if (!baseAddress.IsAbsoluteUri || baseAddress.Scheme != Uri.UriSchemeHttps)
            throw new ArgumentException("MATRIX payment API must use HTTPS.", nameof(baseAddress));
        _http = handler is null
            ? new HttpClient { BaseAddress = new Uri(baseAddress.AbsoluteUri.TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(20) }
            : new HttpClient(handler, true) { BaseAddress = new Uri(baseAddress.AbsoluteUri.TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(20) };
    }

    public async Task<MatrixPaymentInitiation> InitiateAsync(string businessSlug, string packageId, string phone, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(businessSlug) || businessSlug.Any(char.IsControl) || businessSlug.Length > 200)
            throw new ArgumentException("Business slug is invalid.", nameof(businessSlug));
        if (string.IsNullOrWhiteSpace(packageId) || packageId.Length > 100 || packageId.Any(char.IsControl))
            throw new ArgumentException("Package ID is invalid.", nameof(packageId));
        if (string.IsNullOrWhiteSpace(phone) || phone.Length > 24 || phone.Any(char.IsControl))
            throw new ArgumentException("M-PESA phone is invalid.", nameof(phone));

        using var response = await _http.PostAsJsonAsync($"api/v1/matrix/captive/{Uri.EscapeDataString(businessSlug)}/payments", new { phone, packageId }, cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException(await ReadErrorAsync(response, cancellationToken));
        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
        var data = document.RootElement.GetProperty("data");
        return new MatrixPaymentInitiation(
            data.GetProperty("paymentId").GetString()!,
            data.GetProperty("displayReference").GetString()!,
            data.GetProperty("status").GetString()!,
            data.GetProperty("message").GetString()!);
    }

    public void Dispose() => _http.Dispose();

    private static async Task<string> ReadErrorAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
            if (document.RootElement.TryGetProperty("error", out var error) && error.TryGetProperty("message", out var message))
                return $"MATRIX returned HTTP {(int)response.StatusCode}: {message.GetString()}";
        }
        catch (JsonException) { }
        return $"MATRIX returned HTTP {(int)response.StatusCode}.";
    }
}
