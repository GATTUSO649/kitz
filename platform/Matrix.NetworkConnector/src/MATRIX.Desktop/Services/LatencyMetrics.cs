using System.Net.NetworkInformation;

namespace MATRIX.Desktop.Services;

public sealed record LatencySummary(int Sent, int Received, double PacketLossPercent, long? MinimumMs, long? AverageMs, long? MaximumMs, double? JitterMs);

public static class LatencyMetrics
{
    public static LatencySummary Summarize(IReadOnlyList<long?> samples)
    {
        if (samples.Count == 0) throw new ArgumentException("At least one sample is required.", nameof(samples));
        var successes = samples.Where(sample => sample is not null).Select(sample => sample!.Value).ToArray();
        var loss = (samples.Count - successes.Length) * 100d / samples.Count;
        double? jitter = successes.Length < 2 ? null : successes.Zip(successes.Skip(1), (left, right) => (double)Math.Abs(right - left)).Average();
        return new LatencySummary(
            samples.Count,
            successes.Length,
            loss,
            successes.Length == 0 ? null : successes.Min(),
            successes.Length == 0 ? null : (long)Math.Round(successes.Average()),
            successes.Length == 0 ? null : successes.Max(),
            jitter);
    }

    public static async Task<LatencySummary> MeasureAsync(string host, int count = 10, int timeoutMs = 1500, CancellationToken cancellationToken = default)
    {
        if (count is < 1 or > 100) throw new ArgumentOutOfRangeException(nameof(count), "Sample count must be between 1 and 100.");
        var samples = new List<long?>(count);
        using var ping = new Ping();
        for (var index = 0; index < count; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            try
            {
                var reply = await ping.SendPingAsync(host, timeoutMs);
                samples.Add(reply.Status == IPStatus.Success ? reply.RoundtripTime : null);
            }
            catch (PingException) { samples.Add(null); }
        }
        return Summarize(samples);
    }
}