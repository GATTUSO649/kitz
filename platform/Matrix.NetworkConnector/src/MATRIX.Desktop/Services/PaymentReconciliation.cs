namespace MATRIX.Desktop.Services;

public enum PaymentVerificationState
{
    AwaitingPayment,
    PendingVerification,
    Verified,
    Rejected
}

public sealed record PaymentOrder(
    string TransactionId,
    string BusinessId,
    string CustomerId,
    string PackageId,
    string RouterId,
    decimal Amount,
    string Currency);

public sealed record ProviderPaymentEvidence(
    string TransactionId,
    string BusinessId,
    string CustomerId,
    string PackageId,
    string RouterId,
    string Provider,
    string ProviderReference,
    string CallbackId,
    decimal Amount,
    string Currency,
    string ProviderStatus,
    bool ProviderSignatureVerified);

public sealed record PaymentReconciliationResult(PaymentVerificationState State, string Reason);

public static class PaymentReconciliation
{
    public static PaymentReconciliationResult Evaluate(PaymentOrder order, ProviderPaymentEvidence evidence)
    {
        if (!evidence.ProviderSignatureVerified)
            return new PaymentReconciliationResult(PaymentVerificationState.PendingVerification, "Provider authenticity has not been verified.");
        if (!string.Equals(evidence.ProviderStatus, "SUCCESS", StringComparison.OrdinalIgnoreCase))
            return new PaymentReconciliationResult(PaymentVerificationState.PendingVerification, "Provider has not confirmed successful payment.");
        if (string.IsNullOrWhiteSpace(evidence.Provider) || string.IsNullOrWhiteSpace(evidence.ProviderReference) || string.IsNullOrWhiteSpace(evidence.CallbackId))
            return new PaymentReconciliationResult(PaymentVerificationState.Rejected, "Provider and transaction references are required.");
        if (!string.Equals(order.TransactionId, evidence.TransactionId, StringComparison.Ordinal) ||
            !string.Equals(order.BusinessId, evidence.BusinessId, StringComparison.Ordinal) ||
            !string.Equals(order.CustomerId, evidence.CustomerId, StringComparison.Ordinal) ||
            !string.Equals(order.PackageId, evidence.PackageId, StringComparison.Ordinal) ||
            !string.Equals(order.RouterId, evidence.RouterId, StringComparison.Ordinal))
            return new PaymentReconciliationResult(PaymentVerificationState.Rejected, "Payment evidence does not belong to this transaction, business, customer, package, or router.");
        if (order.Amount != evidence.Amount || !string.Equals(order.Currency, evidence.Currency, StringComparison.OrdinalIgnoreCase))
            return new PaymentReconciliationResult(PaymentVerificationState.Rejected, "Verified payment amount or currency does not match the order.");
        return new PaymentReconciliationResult(PaymentVerificationState.Verified, "Provider evidence matches the order. Access activation still requires a separate verified router operation.");
    }

    public static PaymentVerificationState CustomerClaimsPayment() => PaymentVerificationState.PendingVerification;
}