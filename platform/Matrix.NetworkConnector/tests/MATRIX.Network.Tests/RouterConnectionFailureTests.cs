using System.Net.Sockets;
using System.Security.Authentication;
using MATRIX.Desktop.Services;

namespace MATRIX.Network.Tests;

public sealed class RouterConnectionFailureTests
{
    [Fact]
    public void ClassifiesReachabilityAndAuthenticationFailuresSeparately()
    {
        Assert.Equal(RouterConnectionFailureKind.Unreachable, RouterConnectionFailureClassifier.Classify(new SocketException()));
        Assert.Equal(RouterConnectionFailureKind.AuthenticationRejected, RouterConnectionFailureClassifier.Classify(new RouterOsAuthenticationException("login rejected")));
        Assert.Equal(RouterConnectionFailureKind.ApiRequestRejected, RouterConnectionFailureClassifier.Classify(new RouterOsApiException("permission denied")));
        Assert.Equal(RouterConnectionFailureKind.SecureTransportFailed, RouterConnectionFailureClassifier.Classify(new AuthenticationException("certificate rejected")));
    }

    [Fact]
    public void AuthenticationMessageDoesNotDescribeRouterAsUnreachable()
    {
        var message = RouterConnectionFailureClassifier.Describe(new RouterOsAuthenticationException("login rejected"));

        Assert.Contains("Router reachable", message, StringComparison.Ordinal);
        Assert.Contains("username or password", message, StringComparison.Ordinal);
    }
}