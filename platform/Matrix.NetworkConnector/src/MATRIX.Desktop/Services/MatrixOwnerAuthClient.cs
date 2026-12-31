using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace MATRIX.Desktop.Services;

public sealed record MatrixOwnerSession(
    string AccountId,
    string Name,
    string Email,
    string Role,
    string? BusinessId,
    string? BusinessName);

public sealed class MatrixOwnerAuthenticationException(HttpStatusCode statusCode, string message) : Exception(message)
{
    public HttpStatusCode StatusCode { get; } = statusCode;
}

public sealed record MatrixBusinessContext(string Id, string Name, string Slug, string Status);

public sealed class MatrixOwnerAuthClient : IDisposable
{
    private readonly HttpClient _httpClient;

    public MatrixOwnerAuthClient(Uri? baseAddress = null, HttpMessageHandler? handler = null)
    {
        var address = baseAddress ?? ResolveBaseAddress();
        if (!address.IsAbsoluteUri || (address.Scheme != Uri.UriSchemeHttps && !(address.IsLoopback && address.Scheme == Uri.UriSchemeHttp)))
            throw new ArgumentException("The MATRIX Owner Portal API must use HTTPS outside localhost.", nameof(baseAddress));

        if (handler is null)
        {
            handler = new HttpClientHandler
            {
                AllowAutoRedirect = false,
                CookieContainer = new CookieContainer(),
                UseCookies = true
            };
        }

        _httpClient = new HttpClient(handler, disposeHandler: true)
        {
            BaseAddress = new Uri(address.AbsoluteUri.TrimEnd('/') + "/"),
            Timeout = TimeSpan.FromSeconds(15)
        };
        _httpClient.DefaultRequestHeaders.Add("x-matrix-client", "matrix-network-connector");
        _httpClient.DefaultRequestHeaders.Add("Origin", "https://matrixx.co.ke");
    }

    public async Task<MatrixOwnerSession> LoginAsync(string email, string password, CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.PostAsJsonAsync(
            "api/v1/matrix/auth/login",
            new { email, password },
            cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw await CreateAuthenticationExceptionAsync(response, cancellationToken);

        return await GetSessionAsync(cancellationToken);
    }

    public async Task<MatrixOwnerSession> GetSessionAsync(CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.GetAsync("api/v1/matrix/auth/me", cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw await CreateAuthenticationExceptionAsync(response, cancellationToken, sessionVerification: true);

        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
        if (!document.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("MATRIX returned an invalid owner session response.");

        return new MatrixOwnerSession(
            ReadRequiredString(data, "accountId"),
            ReadRequiredString(data, "name"),
            ReadRequiredString(data, "email"),
            ReadRequiredString(data, "role"),
            ReadOptionalString(data, "businessId"),
            ReadOptionalString(data, "businessName"));
    }

    public async Task<MatrixBusinessContext> GetBusinessAsync(CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.GetAsync("api/v1/matrix/business", cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw await CreateAuthenticationExceptionAsync(response, cancellationToken, sessionVerification: true);
        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
        if (!document.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Object)
            throw new InvalidDataException("MATRIX returned an invalid business response.");
        return new MatrixBusinessContext(
            ReadRequiredString(data, "id"),
            ReadRequiredString(data, "name"),
            ReadRequiredString(data, "slug"),
            ReadRequiredString(data, "status"));
    }

    public async Task<(string RouterId, string AgentId, string SetupCode)> PairRouterAsync(string gatewayIp, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(gatewayIp) || gatewayIp.Any(char.IsControl))
            throw new ArgumentException("Router gateway IP is invalid.", nameof(gatewayIp));
        using var response = await _httpClient.PostAsJsonAsync("api/v1/matrix/routers/pair", new { gatewayIp, connectionMethod = "api" }, cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw await CreateAuthenticationExceptionAsync(response, cancellationToken);
        using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
        if (!document.RootElement.TryGetProperty("data", out var data)) throw new InvalidDataException("MATRIX returned an invalid router-pairing response.");
        var router = data.GetProperty("router");
        return (ReadRequiredString(router, "id"), ReadRequiredString(data, "agentId"), ReadRequiredString(data, "setupCode"));
    }

    public async Task LogoutAsync(CancellationToken cancellationToken = default)
    {
        using var response = await _httpClient.PostAsync("api/v1/matrix/auth/logout", content: null, cancellationToken);
        if (response.StatusCode is HttpStatusCode.Unauthorized or HttpStatusCode.Forbidden)
            return;
        if (!response.IsSuccessStatusCode)
            throw await CreateAuthenticationExceptionAsync(response, cancellationToken);
    }

    public void Dispose() => _httpClient.Dispose();

    private static Uri ResolveBaseAddress()
    {
        var configured = Environment.GetEnvironmentVariable("MATRIX_OWNER_API_BASE_URL");
        return new Uri(string.IsNullOrWhiteSpace(configured) ? "https://matrixx.co.ke/" : configured, UriKind.Absolute);
    }

    private static async Task<MatrixOwnerAuthenticationException> CreateAuthenticationExceptionAsync(HttpResponseMessage response, CancellationToken cancellationToken, bool sessionVerification = false)
    {
        var message = response.StatusCode switch
        {
            HttpStatusCode.Unauthorized when sessionVerification => "MATRIX accepted sign-in, but the returned session could not be verified. Sign in again.",
            HttpStatusCode.Unauthorized => "The MATRIX email or password is incorrect.",
            HttpStatusCode.Forbidden => await ReadServerMessageAsync(response, cancellationToken),
            HttpStatusCode.TooManyRequests => "Too many sign-in attempts. Wait a moment and try again.",
            HttpStatusCode.ServiceUnavailable => "MATRIX account services are temporarily unavailable.",
            _ => await ReadServerMessageAsync(response, cancellationToken)
        };
        return new MatrixOwnerAuthenticationException(response.StatusCode, message);
    }

    private static async Task<string> ReadServerMessageAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            using var document = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(cancellationToken), cancellationToken: cancellationToken);
            if (document.RootElement.TryGetProperty("error", out var error)
                && error.TryGetProperty("message", out var message)
                && message.ValueKind == JsonValueKind.String
                && !string.IsNullOrWhiteSpace(message.GetString()))
                return message.GetString()!;
        }
        catch (JsonException) { }

        return "MATRIX sign-in could not be completed. Try again later.";
    }

    private static string ReadRequiredString(JsonElement data, string propertyName)
    {
        if (data.TryGetProperty(propertyName, out var value) && value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(value.GetString()))
            return value.GetString()!;
        throw new InvalidDataException("MATRIX returned an incomplete owner session.");
    }

    private static string? ReadOptionalString(JsonElement data, string propertyName)
        => data.TryGetProperty(propertyName, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
}