namespace MATRIX.Desktop.Services;

public sealed record SyncEnvelope(string EventId, string? BusinessId, string EventType, string Payload, DateTime CreatedAt);
public sealed record SyncAcknowledgement(string EventId, bool Accepted, string? Message);
public sealed record SyncDispatchSummary(int Sent, int Acknowledged, int Deferred, IReadOnlyList<string> Errors);

public interface ISyncOutbox
{
    IReadOnlyList<SyncQueueItem> GetSyncOutbox(int limit = 500);
    void MarkSyncEventDelivered(string eventId);
    void RecordSyncFailure(string eventId, string error, int maxAttempts = 8);
}

public interface ISyncTransport
{
    Task<SyncAcknowledgement> SendAsync(SyncEnvelope envelope, CancellationToken cancellationToken = default);
}

public sealed class SyncDispatchService(ISyncOutbox outbox, ISyncTransport transport)
{
    public async Task<SyncDispatchSummary> DispatchDueAsync(DateTime utcNow, int batchSize = 25, CancellationToken cancellationToken = default)
    {
        if (batchSize is < 1 or > 500) throw new ArgumentOutOfRangeException(nameof(batchSize));
        var due = outbox.GetSyncOutbox()
            .Where(item => item.Status == "Pending" && item.NextAttemptAt.ToUniversalTime() <= utcNow)
            .Take(batchSize)
            .ToArray();
        var acknowledged = 0;
        var deferred = 0;
        var errors = new List<string>();
        foreach (var item in due)
        {
            cancellationToken.ThrowIfCancellationRequested();
            try
            {
                var response = await transport.SendAsync(new SyncEnvelope(item.EventId, item.BusinessId, item.EventType, item.Payload, item.CreatedAt), cancellationToken);
                if (!response.Accepted || !string.Equals(response.EventId, item.EventId, StringComparison.Ordinal))
                    throw new InvalidOperationException(response.Message ?? "Server did not acknowledge the exact event ID.");
                outbox.MarkSyncEventDelivered(item.EventId);
                acknowledged++;
            }
            catch (Exception exception) when (exception is not OperationCanceledException)
            {
                outbox.RecordSyncFailure(item.EventId, exception.Message);
                errors.Add($"{item.EventId}: {exception.Message}");
                deferred++;
            }
        }
        return new SyncDispatchSummary(due.Length, acknowledged, deferred, errors);
    }
}