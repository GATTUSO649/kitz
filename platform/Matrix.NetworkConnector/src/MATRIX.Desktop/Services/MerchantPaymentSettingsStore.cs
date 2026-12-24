using System.IO;
using System.Text.Json;

namespace MATRIX.Desktop.Services;

public enum MerchantPaymentMethod
{
    ManualInstructions,
    DarajaTill,
    DarajaPaybill,
    AggregatorPendingContract
}

public sealed record MerchantPaymentSettings(
    string BusinessId,
    MerchantPaymentMethod Method,
    string TillNumber,
    string PaybillNumber,
    string AccountReference,
    string Shortcode,
    string ConsumerKey,
    string ConsumerSecret,
    string Passkey,
    string CallbackUrl,
    string AggregatorName,
    DateTime UpdatedAt);

public sealed class MerchantPaymentSettingsStore
{
    private readonly string _settingsPath;

    public MerchantPaymentSettingsStore(string? settingsPath = null)
    {
        _settingsPath = settingsPath ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "MATRIX", "NetworkConnector", "merchant-payments.dpapi");
    }

    public IReadOnlyList<MerchantPaymentSettings> LoadAll()
    {
        if (!File.Exists(_settingsPath)) return Array.Empty<MerchantPaymentSettings>();
        var json = CredentialProtector.Unprotect(File.ReadAllBytes(_settingsPath));
        return JsonSerializer.Deserialize<List<MerchantPaymentSettings>>(json) ?? new List<MerchantPaymentSettings>();
    }

    public MerchantPaymentSettings? Load(string businessId) => LoadAll().FirstOrDefault(item => item.BusinessId == businessId);

    public void Save(MerchantPaymentSettings settings)
    {
        Validate(settings);
        var all = LoadAll().Where(item => item.BusinessId != settings.BusinessId).Append(settings with { UpdatedAt = DateTime.UtcNow }).ToList();
        var folder = Path.GetDirectoryName(Path.GetFullPath(_settingsPath))!;
        Directory.CreateDirectory(folder);
        var protectedBytes = CredentialProtector.Protect(JsonSerializer.Serialize(all));
        File.WriteAllBytes(_settingsPath, protectedBytes);
    }

    public void Delete(string businessId)
    {
        var all = LoadAll().Where(item => item.BusinessId != businessId).ToList();
        if (all.Count == 0)
        {
            if (File.Exists(_settingsPath)) File.Delete(_settingsPath);
            return;
        }
        File.WriteAllBytes(_settingsPath, CredentialProtector.Protect(JsonSerializer.Serialize(all)));
    }

    public static string GetReadiness(MerchantPaymentSettings settings) => settings.Method switch
    {
        MerchantPaymentMethod.ManualInstructions => string.IsNullOrWhiteSpace(settings.TillNumber) && string.IsNullOrWhiteSpace(settings.PaybillNumber)
            ? "PENDING CONFIGURATION · Enter the merchant's Till or Paybill details."
            : "READY FOR MANUAL PAYMENT INSTRUCTIONS · Payment still requires independent reconciliation.",
        MerchantPaymentMethod.DarajaTill or MerchantPaymentMethod.DarajaPaybill => string.IsNullOrWhiteSpace(settings.ConsumerKey) || string.IsNullOrWhiteSpace(settings.ConsumerSecret) || string.IsNullOrWhiteSpace(settings.Passkey) || string.IsNullOrWhiteSpace(settings.CallbackUrl)
            ? "PENDING CONFIGURATION · Daraja credentials and a verified HTTPS callback endpoint are required."
            : "READY FOR DARAJA CREDENTIAL VALIDATION · Production shortcode permissions and callback verification remain untested.",
        MerchantPaymentMethod.AggregatorPendingContract => "PENDING PROVIDER CONTRACT · Do not enable until the aggregator's multi-merchant settlement and verification API is verified.",
        _ => "PENDING CONFIGURATION"
    };

    private static void Validate(MerchantPaymentSettings settings)
    {
        if (string.IsNullOrWhiteSpace(settings.BusinessId) || settings.BusinessId.Any(char.IsControl))
            throw new ArgumentException("A business ID is required.", nameof(settings));
        if (settings.TillNumber.Length > 20 || settings.PaybillNumber.Length > 20 || settings.Shortcode.Length > 20)
            throw new ArgumentException("Payment destination or shortcode is too long.", nameof(settings));
        if (settings.Method == MerchantPaymentMethod.ManualInstructions && string.IsNullOrWhiteSpace(settings.TillNumber) && string.IsNullOrWhiteSpace(settings.PaybillNumber))
            throw new ArgumentException("Manual instructions require this business's Till or Paybill number.", nameof(settings));
        if (settings.Method is MerchantPaymentMethod.DarajaTill or MerchantPaymentMethod.DarajaPaybill)
        {
            var destination = settings.Method == MerchantPaymentMethod.DarajaTill ? settings.TillNumber : settings.PaybillNumber;
            if (string.IsNullOrWhiteSpace(destination) || string.IsNullOrWhiteSpace(settings.Shortcode) || string.IsNullOrWhiteSpace(settings.ConsumerKey) || string.IsNullOrWhiteSpace(settings.ConsumerSecret) || string.IsNullOrWhiteSpace(settings.Passkey))
                throw new ArgumentException("Daraja setup requires a destination number, shortcode, consumer key, consumer secret, and passkey.", nameof(settings));
            if (!Uri.TryCreate(settings.CallbackUrl, UriKind.Absolute, out var callback) || callback.Scheme != Uri.UriSchemeHttps)
                throw new ArgumentException("Daraja callbacks must use a verified HTTPS endpoint.", nameof(settings));
        }
        if (settings.Method == MerchantPaymentMethod.AggregatorPendingContract && string.IsNullOrWhiteSpace(settings.AggregatorName))
            throw new ArgumentException("Specify the aggregator name; integration remains disabled until its contract is verified.", nameof(settings));
    }
}