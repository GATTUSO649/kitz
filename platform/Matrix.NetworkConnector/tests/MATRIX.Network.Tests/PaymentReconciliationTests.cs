using MATRIX.Desktop.Services;

namespace MATRIX.Network.Tests;

public sealed class PaymentReconciliationTests
{
    private static readonly PaymentOrder Order = new("order-1", "business-a", "customer-1", "package-1", "router-1", 10m, "KES");

    [Fact]
    public void CustomerPaymentClaimNeverVerifiesPayment()
    {
        Assert.Equal(PaymentVerificationState.PendingVerification, PaymentReconciliation.CustomerClaimsPayment());
    }

    [Fact]
    public void ProviderEvidenceWithoutVerifiedSignatureRemainsPending()
    {
        var result = PaymentReconciliation.Evaluate(Order, Evidence() with { ProviderSignatureVerified = false });

        Assert.Equal(PaymentVerificationState.PendingVerification, result.State);
    }

    [Fact]
    public void MatchingVerifiedProviderEvidenceCanBeReconciled()
    {
        var result = PaymentReconciliation.Evaluate(Order, Evidence());

        Assert.Equal(PaymentVerificationState.Verified, result.State);
        Assert.Contains("separate verified router operation", result.Reason);
    }

    [Theory]
    [InlineData("BusinessId")]
    [InlineData("CustomerId")]
    [InlineData("PackageId")]
    [InlineData("RouterId")]
    public void EvidenceFromDifferentTenantOrOrderIsRejected(string field)
    {
        var evidence = field switch
        {
            "BusinessId" => Evidence() with { BusinessId = "business-b" },
            "CustomerId" => Evidence() with { CustomerId = "customer-b" },
            "PackageId" => Evidence() with { PackageId = "package-b" },
            _ => Evidence() with { RouterId = "router-b" }
        };

        Assert.Equal(PaymentVerificationState.Rejected, PaymentReconciliation.Evaluate(Order, evidence).State);
    }

    [Fact]
    public void AmountCurrencyAndProviderStatusMustMatch()
    {
        Assert.Equal(PaymentVerificationState.Rejected, PaymentReconciliation.Evaluate(Order, Evidence() with { Amount = 20m }).State);
        Assert.Equal(PaymentVerificationState.Rejected, PaymentReconciliation.Evaluate(Order, Evidence() with { Currency = "USD" }).State);
        Assert.Equal(PaymentVerificationState.PendingVerification, PaymentReconciliation.Evaluate(Order, Evidence() with { ProviderStatus = "PENDING" }).State);
    }

    private static ProviderPaymentEvidence Evidence() => new("order-1", "business-a", "customer-1", "package-1", "router-1", "Daraja", "mpesa-ref-1", "callback-1", 10m, "KES", "SUCCESS", true);
}