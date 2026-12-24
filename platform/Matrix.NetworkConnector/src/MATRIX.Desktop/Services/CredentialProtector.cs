using System.Security.Cryptography;
using System.Text;

namespace MATRIX.Desktop.Services;

public static class CredentialProtector
{
    private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("MATRIX.NetworkConnector.Credentials.v1");

    public static byte[] Protect(string secret) => ProtectedData.Protect(Encoding.UTF8.GetBytes(secret), Entropy, DataProtectionScope.CurrentUser);
    public static string Unprotect(byte[] protectedSecret) => Encoding.UTF8.GetString(ProtectedData.Unprotect(protectedSecret, Entropy, DataProtectionScope.CurrentUser));
}