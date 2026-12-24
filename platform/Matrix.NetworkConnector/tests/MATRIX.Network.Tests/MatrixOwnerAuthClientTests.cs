using System.Net;
using System.Text;
using MATRIX.Desktop.Services;

namespace MATRIX.Network.Tests;

public sealed class MatrixOwnerAuthClientTests
{
    [Fact]
    public async Task LoginUsesOwnerPortalSessionEndpoints()
    {
        var handler = new StubHandler((request, _) => Task.FromResult(request.RequestUri!.AbsolutePath.EndsWith("/login", StringComparison.Ordinal)
            ? JsonResponse(HttpStatusCode.OK, "{\"data\":{\"signedIn\":true}}")
            : JsonResponse(HttpStatusCode.OK, "{\"data\":{\"accountId\":\"account-1\",\"name\":\"Owner\",\"email\":\"owner@example.com\",\"role\":\"owner\",\"businessId\":\"business-1\",\"businessName\":\"Example\"}}")));
        using var client = new MatrixOwnerAuthClient(new Uri("https://matrixx.example/"), handler);

        var session = await client.LoginAsync("owner@example.com", "owner-password");

        Assert.Equal("owner", session.Role);
        Assert.Equal("business-1", session.BusinessId);
        Assert.Equal(2, handler.Requests.Count);
        Assert.EndsWith("/api/v1/matrix/auth/login", handler.Requests[0].Path, StringComparison.Ordinal);
        Assert.EndsWith("/api/v1/matrix/auth/me", handler.Requests[1].Path, StringComparison.Ordinal);
        Assert.Equal("matrix-network-connector", handler.Requests[0].ClientMarker);
        Assert.Contains("owner-password", handler.Requests[0].Body, StringComparison.Ordinal);
    }

    [Fact]
    public async Task LoginReportsInvalidCredentialsSeparately()
    {
        var handler = new StubHandler((_, _) => Task.FromResult(JsonResponse(HttpStatusCode.Unauthorized, "{\"error\":{\"code\":\"MATRIX_INVALID_CREDENTIALS\"}}")));
        using var client = new MatrixOwnerAuthClient(new Uri("https://matrixx.example/"), handler);

        var exception = await Assert.ThrowsAsync<MatrixOwnerAuthenticationException>(() => client.LoginAsync("owner@example.com", "wrong"));

        Assert.Equal(HttpStatusCode.Unauthorized, exception.StatusCode);
        Assert.Contains("email or password is incorrect", exception.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Single(handler.Requests);
    }

    [Fact]
    public async Task LoginShowsTheActualOriginRejectionReason()
    {
        var handler = new StubHandler((_, _) => Task.FromResult(JsonResponse(HttpStatusCode.Forbidden, "{\"error\":{\"code\":\"ORIGIN_REJECTED\",\"message\":\"The request origin is not allowed.\"}}")));
        using var client = new MatrixOwnerAuthClient(new Uri("https://matrixx.example/"), handler);

        var exception = await Assert.ThrowsAsync<MatrixOwnerAuthenticationException>(() => client.LoginAsync("owner@example.com", "owner-password"));

        Assert.Equal(HttpStatusCode.Forbidden, exception.StatusCode);
        Assert.Equal("The request origin is not allowed.", exception.Message);
    }

    [Fact]
    public async Task SessionVerificationFailureIsNotReportedAsWrongPassword()
    {
        var handler = new StubHandler((request, _) => Task.FromResult(request.RequestUri!.AbsolutePath.EndsWith("/login", StringComparison.Ordinal)
            ? JsonResponse(HttpStatusCode.OK, "{\"data\":{\"signedIn\":true}}")
            : JsonResponse(HttpStatusCode.Unauthorized, "{\"error\":{\"code\":\"MATRIX_UNAUTHENTICATED\"}}")));
        using var client = new MatrixOwnerAuthClient(new Uri("https://matrixx.example/"), handler);

        var exception = await Assert.ThrowsAsync<MatrixOwnerAuthenticationException>(() => client.LoginAsync("owner@example.com", "owner-password"));

        Assert.Contains("session could not be verified", exception.Message, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("password is incorrect", exception.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task BusinessContextAndPaymentInitiationUseExistingMatrixRoutes()
    {
        var handler = new StubHandler((request, _) =>
        {
            if (request.RequestUri!.AbsolutePath.EndsWith("/business", StringComparison.Ordinal))
                return Task.FromResult(JsonResponse(HttpStatusCode.OK, "{\"data\":{\"id\":\"business-1\",\"name\":\"Example\",\"slug\":\"example\",\"status\":\"active\"}}"));
            return Task.FromResult(JsonResponse(HttpStatusCode.Accepted, "{\"data\":{\"paymentId\":\"payment-1\",\"displayReference\":\"MX-ABC123\",\"status\":\"pending\",\"message\":\"Check your phone and enter your M-PESA PIN.\"}}"));
        });
        using var owner = new MatrixOwnerAuthClient(new Uri("https://matrixx.example/"), handler);
        using var payment = new MatrixPaymentClient(new Uri("https://matrixx.example/"), handler);

        var business = await owner.GetBusinessAsync();
        var initiation = await payment.InitiateAsync(business.Slug, "package-1", "+254700000000");

        Assert.Equal("example", business.Slug);
        Assert.Equal("pending", initiation.Status);
        Assert.EndsWith("/api/v1/matrix/captive/example/payments", handler.Requests.Last().Path, StringComparison.Ordinal);
        Assert.DoesNotContain("consumerSecret", handler.Requests.Last().Body, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("passkey", handler.Requests.Last().Body, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task PaymentInitiationRejectsInvalidTenantOrPhoneInput()
    {
        using var payment = new MatrixPaymentClient(new Uri("https://matrixx.example/"), new StubHandler((_, _) => Task.FromResult(JsonResponse(HttpStatusCode.Accepted, "{}"))));

        await Assert.ThrowsAsync<ArgumentException>(() => payment.InitiateAsync("bad\nslug", "package-1", "254700000000"));
        await Assert.ThrowsAsync<ArgumentException>(() => payment.InitiateAsync("example", "package-1", ""));
    }

    [Theory]
    [InlineData("http://matrixx.example/")]
    [InlineData("ftp://matrixx.example/")]
    public void RejectsNonHttpsRemoteApiUris(string address)
    {
        Assert.Throws<ArgumentException>(() => new MatrixOwnerAuthClient(new Uri(address)));
    }

    private static HttpResponseMessage JsonResponse(HttpStatusCode statusCode, string body)
        => new(statusCode) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

    private sealed class StubHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> respond) : HttpMessageHandler
    {
        public List<(string Path, string Body, string? ClientMarker)> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            var clientMarker = request.Headers.TryGetValues("x-matrix-client", out var values) ? values.SingleOrDefault() : null;
            Requests.Add((request.RequestUri!.AbsolutePath, body, clientMarker));
            return await respond(request, cancellationToken);
        }
    }
}