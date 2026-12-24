using Microsoft.Data.Sqlite;
using System.IO;
using System.Security.Cryptography;

namespace MATRIX.Desktop.Services;

public sealed record StoredPackage(long Id, string Name, decimal Price, string Currency, int ValidityMinutes, int DownloadKbps, int UploadKbps, bool Published);
public sealed record AppEvent(long Id, DateTime OccurredAt, string Category, string Message);
public sealed record RegisteredDevice(string Id, string Address, string Hostname, string MacAddress, string DeviceType, string Notes, DateTime RegisteredAt);
public sealed record DeviceObservation(string Address, string Hostname, string MacAddress, string Status, long? LatencyMs, DateTime FirstSeen, DateTime LastSeen, long SeenCount);
public sealed record LocalBusiness(string Id, string Name, string Currency, DateTime CreatedAt);
public sealed record BusinessPackage(long Id, string BusinessId, string Name, string Description, decimal Price, string Currency, int ValidityMinutes, int DownloadKbps, int UploadKbps, long? DataLimitBytes, int MaxDevices, string HotspotProfile, string? RouterAddress, bool IsActive);
public sealed record SyncQueueItem(string EventId, string? BusinessId, string EventType, string Payload, DateTime CreatedAt, int Attempts, DateTime NextAttemptAt, string Status, string? LastError);
public sealed record PaymentLedgerEntry(string TransactionId, string BusinessId, string CustomerId, string PackageId, string RouterId, decimal Amount, string Currency, PaymentVerificationState State, string? ProviderReference, string? CallbackId, string LastReason, DateTime CreatedAt);
public sealed record CustomerRecord(string Id, string BusinessId, string Name, string Phone, string? Email, string? RouterAddress, string Status, DateTime CreatedAt);
public sealed record VoucherRecord(string Id, string BusinessId, long PackageId, string? CustomerId, string Code, string Username, string Password, DateTime CreatedAt, DateTime ExpiresAt, string Status);
public sealed record MonitoringTargetRecord(string Id, string Name, string Target, string Kind, int IntervalSeconds, double? LatencyThresholdMs, double? PacketLossThresholdPercent, bool Enabled, DateTime CreatedAt);
public sealed record MonitoringSampleRecord(long Id, string TargetId, DateTime CapturedAt, bool Success, double? LatencyMs, double? PacketLossPercent, double? DownloadMbps, double? UploadMbps, string? Detail);
public sealed record MonitoringAlertRecord(long Id, string TargetId, DateTime OpenedAt, DateTime? RecoveredAt, string Severity, string Message, bool Acknowledged);
public sealed record ConnectorCommandRecord(string CommandId, string Type, string Payload, string Status, string? Result, string? Error, DateTime StartedAt, DateTime? CompletedAt);

public sealed class LocalDatabase : ISyncOutbox
{
    private readonly string _connectionString;

    public LocalDatabase(string? databasePath = null)
    {
        var folder = databasePath is null
            ? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MATRIX", "NetworkConnector")
            : Path.GetDirectoryName(Path.GetFullPath(databasePath))!;
        Directory.CreateDirectory(folder);
        var path = databasePath is null ? Path.Combine(folder, "matrix-network.db") : Path.GetFullPath(databasePath);
        _connectionString = new SqliteConnectionStringBuilder { DataSource = path }.ToString();
        InitializeSchema();
    }

    public string DatabasePath => new SqliteConnectionStringBuilder(_connectionString).DataSource;

    public string CreateBackup(string targetPath)
    {
        var target = Path.GetFullPath(targetPath);
        if (string.Equals(target, DatabasePath, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Backup destination must not be the active database file.", nameof(targetPath));
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        using var source = Open();
        using var destination = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = target }.ToString());
        destination.Open();
        source.BackupDatabase(destination);
        return target;
    }

    public string VerifyBackup(string backupPath)
    {
        var path = Path.GetFullPath(backupPath);
        if (!File.Exists(path)) throw new FileNotFoundException("Database backup was not found.", path);
        using var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Mode = SqliteOpenMode.ReadOnly }.ToString());
        connection.Open();
        using var command = connection.CreateCommand();
        command.CommandText = "PRAGMA integrity_check";
        var result = command.ExecuteScalar()?.ToString();
        if (!string.Equals(result, "ok", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException($"SQLite integrity check failed: {result ?? "no result"}");
        return "ok";
    }

    public string RestoreFromBackup(string backupPath)
    {
        var sourcePath = Path.GetFullPath(backupPath);
        if (string.Equals(sourcePath, DatabasePath, StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("Cannot restore the active database from itself.", nameof(backupPath));
        VerifyBackup(sourcePath);
        var emergencyBackup = CreateBackup($"{DatabasePath}.{DateTime.UtcNow:yyyyMMdd-HHmmssfff}.pre-restore.db");
        using (var source = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = sourcePath, Mode = SqliteOpenMode.ReadOnly }.ToString()))
        using (var destination = Open())
        {
            source.Open();
            source.BackupDatabase(destination);
        }
        InitializeSchema();
        return emergencyBackup;
    }

    public bool RegisterDevice(DiscoveredHost host, string deviceType = "Unknown", string notes = "")
    {
        if (!System.Net.IPAddress.TryParse(host.Address, out var address) || address.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork)
            throw new ArgumentException("A discovered device must have a valid IPv4 address.", nameof(host));

        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO RegisteredDevices (Id, Address, Hostname, MacAddress, DeviceType, Notes, RegisteredAt) VALUES ($id, $address, $hostname, $mac, $type, $notes, $time) ON CONFLICT(Address) DO NOTHING";
        command.Parameters.AddWithValue("$id", Guid.NewGuid().ToString("N"));
        command.Parameters.AddWithValue("$address", address.ToString());
        command.Parameters.AddWithValue("$hostname", host.Hostname);
        command.Parameters.AddWithValue("$mac", host.MacAddress);
        command.Parameters.AddWithValue("$type", deviceType);
        command.Parameters.AddWithValue("$notes", notes);
        command.Parameters.AddWithValue("$time", DateTime.UtcNow.ToString("O"));
        return command.ExecuteNonQuery() == 1;
    }

    public IReadOnlyList<RegisteredDevice> GetRegisteredDevices()
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, Address, Hostname, MacAddress, DeviceType, Notes, RegisteredAt FROM RegisteredDevices ORDER BY Address";
        using var reader = command.ExecuteReader();
        var devices = new List<RegisteredDevice>();
        while (reader.Read())
            devices.Add(new RegisteredDevice(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4), reader.GetString(5), DateTime.Parse(reader.GetString(6)).ToLocalTime()));
        return devices;
    }

    public void UpdateRegisteredDevice(string id, string name, string deviceType, string notes)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Any(char.IsControl)) throw new ArgumentException("Device ID is invalid.", nameof(id));
        if (string.IsNullOrWhiteSpace(name) || name.Length > 120 || name.Any(char.IsControl)) throw new ArgumentException("Device name must contain 1 to 120 printable characters.", nameof(name));
        if (string.IsNullOrWhiteSpace(deviceType) || deviceType.Length > 60 || deviceType.Any(char.IsControl)) throw new ArgumentException("Device category must contain 1 to 60 printable characters.", nameof(deviceType));
        if (notes.Length > 1000 || notes.Any(character => char.IsControl(character) && character is not '\r' and not '\n' and not '\t')) throw new ArgumentException("Device notes are too long or contain unsupported control characters.", nameof(notes));

        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE RegisteredDevices SET Hostname=$name, DeviceType=$type, Notes=$notes WHERE Id=$id";
        command.Parameters.AddWithValue("$name", name.Trim());
        command.Parameters.AddWithValue("$type", deviceType.Trim());
        command.Parameters.AddWithValue("$notes", notes.Trim());
        command.Parameters.AddWithValue("$id", id);
        if (command.ExecuteNonQuery() != 1)
            throw new InvalidOperationException("Registered device was not found; no inventory changes were saved.");
    }

    public void ForgetDevice(string id)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM RegisteredDevices WHERE Id=$id";
        command.Parameters.AddWithValue("$id", id);
        command.ExecuteNonQuery();
    }

    public void RecordDeviceObservations(IEnumerable<DiscoveredHost> hosts)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "INSERT INTO DeviceObservations (Address, Hostname, MacAddress, Status, LatencyMs, FirstSeen, LastSeen, SeenCount) VALUES ($address, $hostname, $mac, $status, $latency, $seen, $seen, 1) ON CONFLICT(Address) DO UPDATE SET Hostname=excluded.Hostname, MacAddress=excluded.MacAddress, Status=excluded.Status, LatencyMs=excluded.LatencyMs, LastSeen=excluded.LastSeen, SeenCount=DeviceObservations.SeenCount+1";
        var observedAt = DateTime.UtcNow.ToString("O");
        foreach (var host in hosts)
        {
            if (!System.Net.IPAddress.TryParse(host.Address, out var address) || address.AddressFamily != System.Net.Sockets.AddressFamily.InterNetwork)
                continue;
            command.Parameters.Clear();
            command.Parameters.AddWithValue("$address", address.ToString());
            command.Parameters.AddWithValue("$hostname", host.Hostname ?? "");
            command.Parameters.AddWithValue("$mac", host.MacAddress ?? "");
            command.Parameters.AddWithValue("$status", host.Status);
            command.Parameters.AddWithValue("$latency", host.LatencyMs is null ? DBNull.Value : host.LatencyMs.Value);
            command.Parameters.AddWithValue("$seen", observedAt);
            command.ExecuteNonQuery();
        }
        transaction.Commit();
    }

    public IReadOnlyList<DeviceObservation> MarkStaleDeviceObservations(TimeSpan staleAfter)
    {
        if (staleAfter < TimeSpan.FromMinutes(1)) throw new ArgumentOutOfRangeException(nameof(staleAfter), "Stale-device threshold must be at least one minute.");
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE DeviceObservations SET Status='Unseen (stale)' WHERE LastSeen < $cutoff AND Status NOT LIKE 'Unseen%'";
        command.Parameters.AddWithValue("$cutoff", DateTime.UtcNow.Subtract(staleAfter).ToString("O"));
        command.ExecuteNonQuery();
        return GetDeviceObservations();
    }

    public IReadOnlyList<DeviceObservation> GetDeviceObservations()
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Address, Hostname, MacAddress, Status, LatencyMs, FirstSeen, LastSeen, SeenCount FROM DeviceObservations ORDER BY LastSeen DESC";
        using var reader = command.ExecuteReader();
        var items = new List<DeviceObservation>();
        while (reader.Read())
            items.Add(new DeviceObservation(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetInt64(4), DateTime.Parse(reader.GetString(5)).ToLocalTime(), DateTime.Parse(reader.GetString(6)).ToLocalTime(), reader.GetInt64(7)));
        return items;
    }

    public IReadOnlyList<LocalBusiness> GetBusinesses()
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, Name, Currency, CreatedAt FROM Businesses ORDER BY Name";
        using var reader = command.ExecuteReader();
        var businesses = new List<LocalBusiness>();
        while (reader.Read())
            businesses.Add(new LocalBusiness(reader.GetString(0), reader.GetString(1), reader.GetString(2), DateTime.Parse(reader.GetString(3)).ToLocalTime()));
        return businesses;
    }

    public void SaveBusiness(LocalBusiness business)
    {
        if (string.IsNullOrWhiteSpace(business.Id) || business.Id.Any(char.IsControl)) throw new ArgumentException("Business ID is invalid.", nameof(business));
        if (string.IsNullOrWhiteSpace(business.Name) || business.Name.Length > 120 || business.Name.Any(char.IsControl)) throw new ArgumentException("Business name is invalid.", nameof(business));
        if (business.Currency.Length != 3 || business.Currency.Any(character => !char.IsAsciiLetter(character))) throw new ArgumentException("Currency must be a three-letter code.", nameof(business));
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO Businesses (Id, Name, Currency, CreatedAt) VALUES ($id, $name, $currency, $created) ON CONFLICT(Id) DO UPDATE SET Name=excluded.Name, Currency=excluded.Currency";
        command.Parameters.AddWithValue("$id", business.Id);
        command.Parameters.AddWithValue("$name", business.Name.Trim());
        command.Parameters.AddWithValue("$currency", business.Currency.ToUpperInvariant());
        command.Parameters.AddWithValue("$created", business.CreatedAt.ToUniversalTime().ToString("O"));
        command.ExecuteNonQuery();
    }

    public IReadOnlyList<BusinessPackage> GetBusinessPackages(string businessId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, BusinessId, Name, Description, Price, Currency, ValidityMinutes, DownloadKbps, UploadKbps, DataLimitBytes, MaxDevices, HotspotProfile, RouterAddress, IsActive FROM BusinessPackages WHERE BusinessId=$business ORDER BY Name";
        command.Parameters.AddWithValue("$business", businessId);
        using var reader = command.ExecuteReader();
        var packages = new List<BusinessPackage>();
        while (reader.Read())
            packages.Add(new BusinessPackage(reader.GetInt64(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), decimal.Parse(reader.GetString(4), System.Globalization.CultureInfo.InvariantCulture), reader.GetString(5), reader.GetInt32(6), reader.GetInt32(7), reader.GetInt32(8), reader.IsDBNull(9) ? null : reader.GetInt64(9), reader.GetInt32(10), reader.GetString(11), reader.IsDBNull(12) ? null : reader.GetString(12), reader.GetInt32(13) != 0));
        return packages;
    }

    public void SaveBusinessPackage(BusinessPackage package)
    {
        ValidateBusinessPackage(package);
        using var connection = Open();
        using var command = connection.CreateCommand();
        if (package.Id > 0)
        {
            command.CommandText = "UPDATE BusinessPackages SET Name=$name, Description=$description, Price=$price, Currency=$currency, ValidityMinutes=$validity, DownloadKbps=$download, UploadKbps=$upload, DataLimitBytes=$data, MaxDevices=$devices, HotspotProfile=$profile, RouterAddress=$router, IsActive=$active WHERE Id=$id AND BusinessId=$business";
            AddBusinessPackageParameters(command, package);
            command.Parameters.AddWithValue("$id", package.Id);
            if (command.ExecuteNonQuery() != 1)
                throw new InvalidOperationException("Package does not exist in the selected business.");
            return;
        }
        command.CommandText = "INSERT INTO BusinessPackages (BusinessId, Name, Description, Price, Currency, ValidityMinutes, DownloadKbps, UploadKbps, DataLimitBytes, MaxDevices, HotspotProfile, RouterAddress, IsActive) VALUES ($business, $name, $description, $price, $currency, $validity, $download, $upload, $data, $devices, $profile, $router, $active) ON CONFLICT(BusinessId, Name) DO UPDATE SET Description=excluded.Description, Price=excluded.Price, Currency=excluded.Currency, ValidityMinutes=excluded.ValidityMinutes, DownloadKbps=excluded.DownloadKbps, UploadKbps=excluded.UploadKbps, DataLimitBytes=excluded.DataLimitBytes, MaxDevices=excluded.MaxDevices, HotspotProfile=excluded.HotspotProfile, RouterAddress=excluded.RouterAddress, IsActive=excluded.IsActive";
        AddBusinessPackageParameters(command, package);
        command.ExecuteNonQuery();
    }

    private static void AddBusinessPackageParameters(SqliteCommand command, BusinessPackage package)
    {
        command.Parameters.AddWithValue("$business", package.BusinessId);
        command.Parameters.AddWithValue("$name", package.Name.Trim());
        command.Parameters.AddWithValue("$description", package.Description.Trim());
        command.Parameters.AddWithValue("$price", package.Price.ToString(System.Globalization.CultureInfo.InvariantCulture));
        command.Parameters.AddWithValue("$currency", package.Currency.ToUpperInvariant());
        command.Parameters.AddWithValue("$validity", package.ValidityMinutes);
        command.Parameters.AddWithValue("$download", package.DownloadKbps);
        command.Parameters.AddWithValue("$upload", package.UploadKbps);
        command.Parameters.AddWithValue("$data", package.DataLimitBytes is null ? DBNull.Value : package.DataLimitBytes.Value);
        command.Parameters.AddWithValue("$devices", package.MaxDevices);
        command.Parameters.AddWithValue("$profile", package.HotspotProfile.Trim());
        command.Parameters.AddWithValue("$router", package.RouterAddress is null ? DBNull.Value : package.RouterAddress);
        command.Parameters.AddWithValue("$active", package.IsActive ? 1 : 0);
    }

    public void DeleteBusinessPackage(long id, string businessId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM BusinessPackages WHERE Id=$id AND BusinessId=$business";
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$business", businessId);
        command.ExecuteNonQuery();
    }

    public CustomerRecord SaveCustomer(string businessId, string name, string phone, string? email, string? routerAddress)
    {
        if (string.IsNullOrWhiteSpace(businessId) || businessId.Any(char.IsControl)) throw new ArgumentException("Business ID is invalid.", nameof(businessId));
        if (string.IsNullOrWhiteSpace(name) || name.Length > 120 || name.Any(char.IsControl)) throw new ArgumentException("Customer name is invalid.", nameof(name));
        if (string.IsNullOrWhiteSpace(phone) || phone.Length > 32 || phone.Any(character => char.IsControl(character))) throw new ArgumentException("Customer phone is invalid.", nameof(phone));
        if (email is not null && (email.Length > 254 || email.Any(char.IsControl))) throw new ArgumentException("Customer email is invalid.", nameof(email));

        var id = Guid.NewGuid().ToString("N");
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO Customers (Id, BusinessId, Name, Phone, Email, RouterAddress, Status, CreatedAt) VALUES ($id, $business, $name, $phone, $email, $router, 'Active', $created) ON CONFLICT(BusinessId, Phone) DO UPDATE SET Name=excluded.Name, Email=excluded.Email, RouterAddress=excluded.RouterAddress, Status='Active'";
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$business", businessId);
        command.Parameters.AddWithValue("$name", name.Trim());
        command.Parameters.AddWithValue("$phone", phone.Trim());
        command.Parameters.AddWithValue("$email", string.IsNullOrWhiteSpace(email) ? DBNull.Value : email.Trim());
        command.Parameters.AddWithValue("$router", string.IsNullOrWhiteSpace(routerAddress) ? DBNull.Value : routerAddress.Trim());
        command.Parameters.AddWithValue("$created", DateTime.UtcNow.ToString("O"));
        command.ExecuteNonQuery();

        command.CommandText = "SELECT Id, BusinessId, Name, Phone, Email, RouterAddress, Status, CreatedAt FROM Customers WHERE BusinessId=$business AND Phone=$phone";
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$business", businessId);
        command.Parameters.AddWithValue("$phone", phone.Trim());
        using var reader = command.ExecuteReader();
        if (!reader.Read()) throw new InvalidOperationException("Customer was not persisted.");
        return new CustomerRecord(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), reader.GetString(6), DateTime.Parse(reader.GetString(7)).ToLocalTime());
    }

    public IReadOnlyList<CustomerRecord> GetCustomers(string businessId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, BusinessId, Name, Phone, Email, RouterAddress, Status, CreatedAt FROM Customers WHERE BusinessId=$business ORDER BY Name";
        command.Parameters.AddWithValue("$business", businessId);
        using var reader = command.ExecuteReader();
        var customers = new List<CustomerRecord>();
        while (reader.Read())
            customers.Add(new CustomerRecord(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), reader.GetString(6), DateTime.Parse(reader.GetString(7)).ToLocalTime()));
        return customers;
    }

    public VoucherRecord GenerateVoucher(string businessId, long packageId, string? customerId)
    {
        if (string.IsNullOrWhiteSpace(businessId) || businessId.Any(char.IsControl)) throw new ArgumentException("Business ID is invalid.", nameof(businessId));
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT ValidityMinutes, HotspotProfile, RouterAddress, IsActive FROM BusinessPackages WHERE Id=$package AND BusinessId=$business";
        command.Parameters.AddWithValue("$package", packageId);
        command.Parameters.AddWithValue("$business", businessId);
        int validityMinutes;
        using (var reader = command.ExecuteReader())
        {
            if (!reader.Read()) throw new InvalidOperationException("The selected package does not belong to this business.");
            validityMinutes = reader.GetInt32(0);
            if (reader.GetInt32(3) == 0) throw new InvalidOperationException("Only active packages can generate vouchers.");
        }

        for (var attempt = 0; attempt < 20; attempt++)
        {
            var code = GenerateToken(10).ToUpperInvariant();
            var username = $"MX-{code}";
            var password = GenerateToken(12);
            var id = Guid.NewGuid().ToString("N");
            var created = DateTime.UtcNow;
            var expires = created.AddMinutes(validityMinutes);
            command.CommandText = "INSERT INTO Vouchers (Id, BusinessId, PackageId, CustomerId, Code, Username, Password, CreatedAt, ExpiresAt, Status) VALUES ($id, $business, $package, $customer, $code, $username, $password, $created, $expires, 'Generated')";
            command.Parameters.Clear();
            command.Parameters.AddWithValue("$id", id);
            command.Parameters.AddWithValue("$business", businessId);
            command.Parameters.AddWithValue("$package", packageId);
            command.Parameters.AddWithValue("$customer", string.IsNullOrWhiteSpace(customerId) ? DBNull.Value : customerId);
            command.Parameters.AddWithValue("$code", code);
            command.Parameters.AddWithValue("$username", username);
            command.Parameters.AddWithValue("$password", password);
            command.Parameters.AddWithValue("$created", created.ToString("O"));
            command.Parameters.AddWithValue("$expires", expires.ToString("O"));
            try
            {
                command.ExecuteNonQuery();
                transaction.Commit();
                QueueSyncEvent(Guid.NewGuid().ToString("N"), businessId, "VoucherGenerated", System.Text.Json.JsonSerializer.Serialize(new { Id = id, Code = code, Username = username, PackageId = packageId, CustomerId = customerId, ExpiresAt = expires }));
                return new VoucherRecord(id, businessId, packageId, customerId, code, username, password, created.ToLocalTime(), expires.ToLocalTime(), "Generated");
            }
            catch (SqliteException exception) when (exception.SqliteExtendedErrorCode == 2067)
            {
                continue;
            }
        }
        throw new InvalidOperationException("Could not generate a unique voucher code after 20 attempts.");
    }

    public IReadOnlyList<VoucherRecord> GetVouchers(string businessId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, BusinessId, PackageId, CustomerId, Code, Username, Password, CreatedAt, ExpiresAt, Status FROM Vouchers WHERE BusinessId=$business ORDER BY CreatedAt DESC";
        command.Parameters.AddWithValue("$business", businessId);
        using var reader = command.ExecuteReader();
        var vouchers = new List<VoucherRecord>();
        while (reader.Read())
            vouchers.Add(new VoucherRecord(reader.GetString(0), reader.GetString(1), reader.GetInt64(2), reader.IsDBNull(3) ? null : reader.GetString(3), reader.GetString(4), reader.GetString(5), reader.GetString(6), DateTime.Parse(reader.GetString(7)).ToLocalTime(), DateTime.Parse(reader.GetString(8)).ToLocalTime(), reader.GetString(9)));
        return vouchers;
    }

    public MonitoringTargetRecord SaveMonitoringTarget(MonitoringTargetRecord target)
    {
        if (string.IsNullOrWhiteSpace(target.Name) || target.Name.Length > 120 || target.Name.Any(char.IsControl)) throw new ArgumentException("Monitor name is invalid.", nameof(target));
        if (string.IsNullOrWhiteSpace(target.Target) || target.Target.Length > 253 || target.Target.Any(char.IsControl)) throw new ArgumentException("Monitor target is invalid.", nameof(target));
        if (target.IntervalSeconds is < 5 or > 3600) throw new ArgumentOutOfRangeException(nameof(target), "Monitor interval must be between 5 and 3600 seconds.");
        if (target.Kind is not ("Ping" or "Tcp" or "Gateway" or "Internet")) throw new ArgumentException("Monitor kind is invalid.", nameof(target));
        if (target.LatencyThresholdMs is < 1 or > 60_000) throw new ArgumentOutOfRangeException(nameof(target), "Latency threshold is invalid.");
        if (target.PacketLossThresholdPercent is < 0 or > 100) throw new ArgumentOutOfRangeException(nameof(target), "Packet-loss threshold is invalid.");

        var id = string.IsNullOrWhiteSpace(target.Id) ? Guid.NewGuid().ToString("N") : target.Id;
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO MonitoringTargets (Id, Name, Target, Kind, IntervalSeconds, LatencyThresholdMs, PacketLossThresholdPercent, Enabled, CreatedAt) VALUES ($id, $name, $target, $kind, $interval, $latency, $loss, $enabled, $created) ON CONFLICT(Id) DO UPDATE SET Name=excluded.Name, Target=excluded.Target, Kind=excluded.Kind, IntervalSeconds=excluded.IntervalSeconds, LatencyThresholdMs=excluded.LatencyThresholdMs, PacketLossThresholdPercent=excluded.PacketLossThresholdPercent, Enabled=excluded.Enabled";
        command.Parameters.AddWithValue("$id", id);
        command.Parameters.AddWithValue("$name", target.Name.Trim());
        command.Parameters.AddWithValue("$target", target.Target.Trim());
        command.Parameters.AddWithValue("$kind", target.Kind);
        command.Parameters.AddWithValue("$interval", target.IntervalSeconds);
        command.Parameters.AddWithValue("$latency", target.LatencyThresholdMs is null ? DBNull.Value : target.LatencyThresholdMs.Value);
        command.Parameters.AddWithValue("$loss", target.PacketLossThresholdPercent is null ? DBNull.Value : target.PacketLossThresholdPercent.Value);
        command.Parameters.AddWithValue("$enabled", target.Enabled ? 1 : 0);
        command.Parameters.AddWithValue("$created", target.CreatedAt.ToUniversalTime().ToString("O"));
        command.ExecuteNonQuery();
        return target with { Id = id };
    }

    public IReadOnlyList<MonitoringTargetRecord> GetMonitoringTargets()
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, Name, Target, Kind, IntervalSeconds, LatencyThresholdMs, PacketLossThresholdPercent, Enabled, CreatedAt FROM MonitoringTargets ORDER BY Name";
        using var reader = command.ExecuteReader();
        var targets = new List<MonitoringTargetRecord>();
        while (reader.Read())
            targets.Add(new MonitoringTargetRecord(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetInt32(4), reader.IsDBNull(5) ? null : reader.GetDouble(5), reader.IsDBNull(6) ? null : reader.GetDouble(6), reader.GetInt32(7) != 0, DateTime.Parse(reader.GetString(8)).ToLocalTime()));
        return targets;
    }

    public void DeleteMonitoringTarget(string id)
    {
        if (string.IsNullOrWhiteSpace(id) || id.Any(char.IsControl)) throw new ArgumentException("Monitor target ID is invalid.", nameof(id));
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM MonitoringTargets WHERE Id=$id";
        command.Parameters.AddWithValue("$id", id);
        command.ExecuteNonQuery();
    }

    public void RecordMonitoringSample(MonitoringTargetRecord target, bool success, double? latencyMs, double? packetLossPercent, string? detail)
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        var captured = DateTime.UtcNow;
        command.CommandText = "INSERT INTO MonitoringSamples (TargetId, CapturedAt, Success, LatencyMs, PacketLossPercent, DownloadMbps, UploadMbps, Detail) VALUES ($target, $captured, $success, $latency, $loss, NULL, NULL, $detail)";
        command.Parameters.AddWithValue("$target", target.Id);
        command.Parameters.AddWithValue("$captured", captured.ToString("O"));
        command.Parameters.AddWithValue("$success", success ? 1 : 0);
        command.Parameters.AddWithValue("$latency", latencyMs is null ? DBNull.Value : latencyMs.Value);
        command.Parameters.AddWithValue("$loss", packetLossPercent is null ? DBNull.Value : packetLossPercent.Value);
        command.Parameters.AddWithValue("$detail", string.IsNullOrWhiteSpace(detail) ? DBNull.Value : detail[..Math.Min(detail.Length, 1000)]);
        command.ExecuteNonQuery();

        var latencyFailure = target.LatencyThresholdMs is not null
            && latencyMs is not null
            && latencyMs.Value > target.LatencyThresholdMs.Value;
        var lossFailure = target.PacketLossThresholdPercent is not null
            && packetLossPercent is not null
            && packetLossPercent.Value > target.PacketLossThresholdPercent.Value;
        var thresholdFailure = !success || latencyFailure || lossFailure;

        string thresholdMessage;
        if (!success)
            thresholdMessage = detail ?? $"Target {target.Target} is unavailable.";
        else if (latencyFailure)
            thresholdMessage = $"Latency {latencyMs!.Value:0.0} ms exceeded threshold {target.LatencyThresholdMs!.Value:0.0} ms.";
        else if (lossFailure)
            thresholdMessage = $"Packet loss {packetLossPercent!.Value:0.0}% exceeded threshold {target.PacketLossThresholdPercent!.Value:0.0}%.";
        else
            thresholdMessage = "Target is healthy.";

        command.CommandText = "SELECT Id FROM MonitoringAlerts WHERE TargetId=$target AND RecoveredAt IS NULL LIMIT 1";
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$target", target.Id);
        var openAlertId = command.ExecuteScalar();

        if (thresholdFailure && openAlertId is null)
        {
            command.CommandText = "INSERT INTO MonitoringAlerts (TargetId, OpenedAt, RecoveredAt, Severity, Message, Acknowledged) VALUES ($target, $opened, NULL, 'Warning', $message, 0)";
            command.Parameters.Clear();
            command.Parameters.AddWithValue("$target", target.Id);
            command.Parameters.AddWithValue("$opened", captured.ToString("O"));
            command.Parameters.AddWithValue("$message", thresholdMessage);
            command.ExecuteNonQuery();
            AddEventInside(connection, "Monitoring", $"Alert opened for {target.Name}: {thresholdMessage}");
        }
        else if (!thresholdFailure && openAlertId is not null)
        {
            command.CommandText = "UPDATE MonitoringAlerts SET RecoveredAt=$recovered, Message=$message WHERE Id=$id AND RecoveredAt IS NULL";
            command.Parameters.Clear();
            command.Parameters.AddWithValue("$recovered", captured.ToString("O"));
            command.Parameters.AddWithValue("$message", $"Recovered: target {target.Target} is healthy.");
            command.Parameters.AddWithValue("$id", Convert.ToInt64(openAlertId, System.Globalization.CultureInfo.InvariantCulture));
            command.ExecuteNonQuery();
            AddEventInside(connection, "Monitoring", $"Alert recovered for {target.Name}: {target.Target} is healthy.");
        }
        transaction.Commit();
    }

    public IReadOnlyList<MonitoringAlertRecord> GetMonitoringAlerts(bool includeRecovered = true)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = includeRecovered
            ? "SELECT Id, TargetId, OpenedAt, RecoveredAt, Severity, Message, Acknowledged FROM MonitoringAlerts ORDER BY OpenedAt DESC LIMIT 500"
            : "SELECT Id, TargetId, OpenedAt, RecoveredAt, Severity, Message, Acknowledged FROM MonitoringAlerts WHERE RecoveredAt IS NULL ORDER BY OpenedAt DESC LIMIT 500";
        using var reader = command.ExecuteReader();
        var alerts = new List<MonitoringAlertRecord>();
        while (reader.Read())
            alerts.Add(new MonitoringAlertRecord(reader.GetInt64(0), reader.GetString(1), DateTime.Parse(reader.GetString(2)).ToLocalTime(), reader.IsDBNull(3) ? null : DateTime.Parse(reader.GetString(3)).ToLocalTime(), reader.GetString(4), reader.GetString(5), reader.GetInt32(6) != 0));
        return alerts;
    }

    public int PruneMonitoringHistory(TimeSpan retainedAge, int maximumSamplesPerTarget)
    {
        if (retainedAge < TimeSpan.FromDays(1) || maximumSamplesPerTarget is < 100 or > 10_000_000)
            throw new ArgumentOutOfRangeException(nameof(retainedAge), "Monitoring retention is invalid.");
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "DELETE FROM MonitoringSamples WHERE CapturedAt < $cutoff";
        command.Parameters.AddWithValue("$cutoff", DateTime.UtcNow.Subtract(retainedAge).ToString("O"));
        var removedByAge = command.ExecuteNonQuery();

        command.CommandText = "DELETE FROM MonitoringSamples WHERE Id IN (SELECT Id FROM (SELECT Id, ROW_NUMBER() OVER (PARTITION BY TargetId ORDER BY CapturedAt DESC, Id DESC) AS row_number FROM MonitoringSamples) ranked WHERE row_number > $maximum)";
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$maximum", maximumSamplesPerTarget);
        var removedByCount = command.ExecuteNonQuery();
        transaction.Commit();
        return removedByAge + removedByCount;
    }

    public bool AcknowledgeMonitoringAlert(long alertId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE MonitoringAlerts SET Acknowledged=1 WHERE Id=$id";
        command.Parameters.AddWithValue("$id", alertId);
        return command.ExecuteNonQuery() == 1;
    }

    private void AddEventInside(SqliteConnection connection, string category, string message)
    {
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO AppEvents (OccurredAt, Category, Message) VALUES ($time, $category, $message)";
        command.Parameters.AddWithValue("$time", DateTime.UtcNow.ToString("O"));
        command.Parameters.AddWithValue("$category", category);
        command.Parameters.AddWithValue("$message", message);
        command.ExecuteNonQuery();
    }

    public ConnectorCommandRecord? GetConnectorCommand(string commandId)
    {
        if (string.IsNullOrWhiteSpace(commandId) || commandId.Length > 120 || commandId.Any(char.IsControl)) throw new ArgumentException("Connector command ID is invalid.", nameof(commandId));
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT CommandId, CommandType, Payload, Status, Result, Error, StartedAt, CompletedAt FROM ConnectorCommands WHERE CommandId=$id";
        command.Parameters.AddWithValue("$id", commandId);
        using var reader = command.ExecuteReader();
        if (!reader.Read()) return null;
        return new ConnectorCommandRecord(reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.IsDBNull(4) ? null : reader.GetString(4), reader.IsDBNull(5) ? null : reader.GetString(5), DateTime.Parse(reader.GetString(6)).ToLocalTime(), reader.IsDBNull(7) ? null : DateTime.Parse(reader.GetString(7)).ToLocalTime());
    }

    public void StartConnectorCommand(string commandId, string agentId, string routerId, string commandType, string payload)
    {
        if (string.IsNullOrWhiteSpace(commandId) || commandId.Length > 120 || commandId.Any(char.IsControl)) throw new ArgumentException("Connector command ID is invalid.", nameof(commandId));
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO ConnectorCommands (CommandId, AgentId, RouterId, CommandType, Payload, Status, StartedAt) VALUES ($id, $agent, $router, $type, $payload, 'Running', $started) ON CONFLICT(CommandId) DO NOTHING";
        command.Parameters.AddWithValue("$id", commandId);
        command.Parameters.AddWithValue("$agent", agentId);
        command.Parameters.AddWithValue("$router", routerId);
        command.Parameters.AddWithValue("$type", commandType);
        command.Parameters.AddWithValue("$payload", payload);
        command.Parameters.AddWithValue("$started", DateTime.UtcNow.ToString("O"));
        command.ExecuteNonQuery();
    }

    public void CompleteConnectorCommand(string commandId, string status, string? result, string? error)
    {
        if (status is not ("succeeded" or "failed") || string.IsNullOrWhiteSpace(commandId)) throw new ArgumentException("Connector command result is invalid.", nameof(status));
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE ConnectorCommands SET Status=$status, Result=$result, Error=$error, CompletedAt=$completed WHERE CommandId=$id";
        command.Parameters.AddWithValue("$status", status);
        command.Parameters.AddWithValue("$result", string.IsNullOrWhiteSpace(result) ? DBNull.Value : result[..Math.Min(result.Length, 8000)]);
        command.Parameters.AddWithValue("$error", string.IsNullOrWhiteSpace(error) ? DBNull.Value : error[..Math.Min(error.Length, 2000)]);
        command.Parameters.AddWithValue("$completed", DateTime.UtcNow.ToString("O"));
        command.Parameters.AddWithValue("$id", commandId);
        command.ExecuteNonQuery();
    }

    public void SetVoucherStatus(string voucherId, string status)
    {
        if (string.IsNullOrWhiteSpace(voucherId) || string.IsNullOrWhiteSpace(status) || status.Length > 30 || status.Any(char.IsControl)) throw new ArgumentException("Voucher status is invalid.", nameof(status));
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE Vouchers SET Status=$status WHERE Id=$id";
        command.Parameters.AddWithValue("$status", status);
        command.Parameters.AddWithValue("$id", voucherId);
        if (command.ExecuteNonQuery() != 1) throw new InvalidOperationException("Voucher was not found.");
    }

    private static string GenerateToken(int length)
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        Span<byte> bytes = stackalloc byte[length];
        RandomNumberGenerator.Fill(bytes);
        var characters = new char[length];
        for (var index = 0; index < length; index++) characters[index] = alphabet[bytes[index] % alphabet.Length];
        return new string(characters);
    }

    public bool QueueSyncEvent(string eventId, string? businessId, string eventType, string payload)
    {
        if (string.IsNullOrWhiteSpace(eventId) || eventId.Length > 120 || eventId.Any(char.IsControl)) throw new ArgumentException("Sync event ID is invalid.", nameof(eventId));
        if (string.IsNullOrWhiteSpace(eventType) || eventType.Length > 100 || eventType.Any(char.IsControl)) throw new ArgumentException("Sync event type is invalid.", nameof(eventType));
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO SyncOutbox (EventId, BusinessId, EventType, Payload, CreatedAt, Attempts, NextAttemptAt, Status) VALUES ($id, $business, $type, $payload, $created, 0, $next, 'Pending') ON CONFLICT(EventId) DO NOTHING";
        command.Parameters.AddWithValue("$id", eventId);
        command.Parameters.AddWithValue("$business", businessId is null ? DBNull.Value : businessId);
        command.Parameters.AddWithValue("$type", eventType);
        command.Parameters.AddWithValue("$payload", payload);
        command.Parameters.AddWithValue("$created", DateTime.UtcNow.ToString("O"));
        command.Parameters.AddWithValue("$next", DateTime.UtcNow.ToString("O"));
        return command.ExecuteNonQuery() == 1;
    }

    public IReadOnlyList<SyncQueueItem> GetSyncOutbox(int limit = 500)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT EventId, BusinessId, EventType, Payload, CreatedAt, Attempts, NextAttemptAt, Status, LastError FROM SyncOutbox ORDER BY CreatedAt LIMIT $limit";
        command.Parameters.AddWithValue("$limit", limit);
        using var reader = command.ExecuteReader();
        var items = new List<SyncQueueItem>();
        while (reader.Read())
            items.Add(new SyncQueueItem(reader.GetString(0), reader.IsDBNull(1) ? null : reader.GetString(1), reader.GetString(2), reader.GetString(3), DateTime.Parse(reader.GetString(4)).ToLocalTime(), reader.GetInt32(5), DateTime.Parse(reader.GetString(6)).ToLocalTime(), reader.GetString(7), reader.IsDBNull(8) ? null : reader.GetString(8)));
        return items;
    }

    public void MarkSyncEventDelivered(string eventId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE SyncOutbox SET Status='Delivered', LastError=NULL WHERE EventId=$id AND Status='Pending'";
        command.Parameters.AddWithValue("$id", eventId);
        if (command.ExecuteNonQuery() != 1)
            throw new InvalidOperationException("Only pending sync events can be marked delivered after a server acknowledgement.");
    }

    public void RecordSyncFailure(string eventId, string error, int maxAttempts = 8)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE SyncOutbox SET Attempts=Attempts+1, LastError=$error, Status=CASE WHEN Attempts+1 >= $maximum THEN 'Failed' ELSE 'Pending' END, NextAttemptAt=$next WHERE EventId=$id AND Status='Pending'";
        command.Parameters.AddWithValue("$error", error.Length > 1000 ? error[..1000] : error);
        command.Parameters.AddWithValue("$maximum", maxAttempts);
        command.Parameters.AddWithValue("$id", eventId);
        var attempt = GetSyncAttempts(eventId) + 1;
        var delayMinutes = Math.Min(360, Math.Pow(2, Math.Min(attempt, 8)));
        command.Parameters.AddWithValue("$next", DateTime.UtcNow.AddMinutes(delayMinutes).ToString("O"));
        if (command.ExecuteNonQuery() != 1)
            throw new InvalidOperationException("Only pending sync events can record delivery failures.");
    }

    public void CreatePaymentOrder(PaymentOrder order)
    {
        if (string.IsNullOrWhiteSpace(order.TransactionId) || string.IsNullOrWhiteSpace(order.BusinessId) || string.IsNullOrWhiteSpace(order.CustomerId) || string.IsNullOrWhiteSpace(order.PackageId) || string.IsNullOrWhiteSpace(order.RouterId))
            throw new ArgumentException("Payment orders require transaction, business, customer, package, and router identifiers.", nameof(order));
        if (order.Amount <= 0 || order.Currency.Length != 3 || order.Currency.Any(character => !char.IsAsciiLetter(character)))
            throw new ArgumentException("Payment order amount and currency are invalid.", nameof(order));
        if (!long.TryParse(order.PackageId, out var packageId))
            throw new ArgumentException("Package ID must identify a local business package.", nameof(order));
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT Price, Currency, RouterAddress, IsActive FROM BusinessPackages WHERE Id=$package AND BusinessId=$business";
        command.Parameters.AddWithValue("$package", packageId);
        command.Parameters.AddWithValue("$business", order.BusinessId);
        using (var reader = command.ExecuteReader())
        {
            if (!reader.Read()) throw new InvalidOperationException("Package does not belong to the selected business.");
            var price = decimal.Parse(reader.GetString(0), System.Globalization.CultureInfo.InvariantCulture);
            var currency = reader.GetString(1);
            var routerAddress = reader.IsDBNull(2) ? null : reader.GetString(2);
            var isActive = reader.GetInt32(3) != 0;
            if (!isActive) throw new InvalidOperationException("Inactive packages cannot be purchased.");
            if (price != order.Amount || !string.Equals(currency, order.Currency, StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Order amount and currency must match the selected business package.");
            if (!string.Equals(routerAddress, order.RouterId, StringComparison.Ordinal))
                throw new InvalidOperationException("Order router must match the router assigned to the selected package.");
        }
        command.CommandText = "INSERT INTO PaymentOrders (TransactionId, BusinessId, CustomerId, PackageId, RouterId, Amount, Currency, State, LastReason, CreatedAt) VALUES ($transaction, $business, $customer, $package, $router, $amount, $currency, 'AwaitingPayment', 'Waiting for customer payment.', $created)";
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$transaction", order.TransactionId);
        command.Parameters.AddWithValue("$business", order.BusinessId);
        command.Parameters.AddWithValue("$customer", order.CustomerId);
        command.Parameters.AddWithValue("$package", order.PackageId);
        command.Parameters.AddWithValue("$router", order.RouterId);
        command.Parameters.AddWithValue("$amount", order.Amount.ToString(System.Globalization.CultureInfo.InvariantCulture));
        command.Parameters.AddWithValue("$currency", order.Currency.ToUpperInvariant());
        command.Parameters.AddWithValue("$created", DateTime.UtcNow.ToString("O"));
        command.ExecuteNonQuery();
        transaction.Commit();
    }

    public PaymentLedgerEntry? GetPaymentOrder(string transactionId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT TransactionId, BusinessId, CustomerId, PackageId, RouterId, Amount, Currency, State, ProviderReference, CallbackId, LastReason, CreatedAt FROM PaymentOrders WHERE TransactionId=$transaction";
        command.Parameters.AddWithValue("$transaction", transactionId);
        using var reader = command.ExecuteReader();
        return reader.Read() ? ReadPaymentLedgerEntry(reader) : null;
    }

    public IReadOnlyList<PaymentLedgerEntry> GetPaymentOrders(string? businessId = null)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = businessId is null
            ? "SELECT TransactionId, BusinessId, CustomerId, PackageId, RouterId, Amount, Currency, State, ProviderReference, CallbackId, LastReason, CreatedAt FROM PaymentOrders ORDER BY CreatedAt DESC"
            : "SELECT TransactionId, BusinessId, CustomerId, PackageId, RouterId, Amount, Currency, State, ProviderReference, CallbackId, LastReason, CreatedAt FROM PaymentOrders WHERE BusinessId=$business ORDER BY CreatedAt DESC";
        if (businessId is not null)
            command.Parameters.AddWithValue("$business", businessId);
        using var reader = command.ExecuteReader();
        var entries = new List<PaymentLedgerEntry>();
        while (reader.Read())
            entries.Add(ReadPaymentLedgerEntry(reader));
        return entries;
    }

    public bool RecordCustomerPaymentClaim(string transactionId, string customerId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "UPDATE PaymentOrders SET State='PendingVerification', LastReason='Customer reported payment; provider verification is still required.' WHERE TransactionId=$transaction AND CustomerId=$customer AND State='AwaitingPayment'";
        command.Parameters.AddWithValue("$transaction", transactionId);
        command.Parameters.AddWithValue("$customer", customerId);
        return command.ExecuteNonQuery() == 1;
    }

    public PaymentReconciliationResult ReconcileProviderEvidence(ProviderPaymentEvidence evidence)
    {
        if (!evidence.ProviderSignatureVerified)
            return new PaymentReconciliationResult(PaymentVerificationState.PendingVerification, "Provider authenticity has not been verified.");
        if (string.IsNullOrWhiteSpace(evidence.Provider) || string.IsNullOrWhiteSpace(evidence.CallbackId))
            return new PaymentReconciliationResult(PaymentVerificationState.Rejected, "Provider and callback identifiers are required.");

        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "SELECT TransactionId, State, Reason FROM ProviderCallbacks WHERE Provider=$provider AND CallbackId=$callback";
        command.Parameters.AddWithValue("$provider", evidence.Provider);
        command.Parameters.AddWithValue("$callback", evidence.CallbackId);
        using (var reader = command.ExecuteReader())
        {
            if (reader.Read())
            {
                var existingTransaction = reader.GetString(0);
                var existingState = Enum.Parse<PaymentVerificationState>(reader.GetString(1));
                var existingReason = reader.GetString(2);
                reader.Close();
                transaction.Commit();
                return existingTransaction == evidence.TransactionId
                    ? new PaymentReconciliationResult(existingState, existingReason)
                    : new PaymentReconciliationResult(PaymentVerificationState.Rejected, "This provider callback ID was already used for a different transaction.");
            }
        }

        command.CommandText = "SELECT TransactionId, BusinessId, CustomerId, PackageId, RouterId, Amount, Currency, State, ProviderReference, CallbackId, LastReason, CreatedAt FROM PaymentOrders WHERE TransactionId=$transaction";
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$transaction", evidence.TransactionId);
        PaymentLedgerEntry? entry;
        using (var reader = command.ExecuteReader())
            entry = reader.Read() ? ReadPaymentLedgerEntry(reader) : null;
        if (entry is null)
        {
            transaction.Rollback();
            return new PaymentReconciliationResult(PaymentVerificationState.Rejected, "No matching payment order exists.");
        }
        if (entry.State == PaymentVerificationState.Verified)
        {
            transaction.Rollback();
            return new PaymentReconciliationResult(PaymentVerificationState.Rejected, "Payment order has already been reconciled.");
        }

        var expected = new PaymentOrder(entry.TransactionId, entry.BusinessId, entry.CustomerId, entry.PackageId, entry.RouterId, entry.Amount, entry.Currency);
        var result = PaymentReconciliation.Evaluate(expected, evidence);
        command.CommandText = "UPDATE PaymentOrders SET State=CASE WHEN $state='Rejected' THEN State ELSE $state END, ProviderReference=CASE WHEN $state='Verified' THEN $reference ELSE ProviderReference END, CallbackId=CASE WHEN $state='Verified' THEN $callback ELSE CallbackId END, LastReason=$reason WHERE TransactionId=$transaction AND State IN ('AwaitingPayment','PendingVerification')";
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$state", result.State.ToString());
        command.Parameters.AddWithValue("$reference", evidence.ProviderReference);
        command.Parameters.AddWithValue("$callback", evidence.CallbackId);
        command.Parameters.AddWithValue("$reason", result.Reason);
        command.Parameters.AddWithValue("$transaction", evidence.TransactionId);
        command.ExecuteNonQuery();

        command.CommandText = "INSERT INTO ProviderCallbacks (Provider, CallbackId, TransactionId, State, Reason, ReceivedAt) VALUES ($provider, $callback, $transaction, $state, $reason, $received)";
        command.Parameters.Clear();
        command.Parameters.AddWithValue("$provider", evidence.Provider);
        command.Parameters.AddWithValue("$callback", evidence.CallbackId);
        command.Parameters.AddWithValue("$transaction", evidence.TransactionId);
        command.Parameters.AddWithValue("$state", result.State.ToString());
        command.Parameters.AddWithValue("$reason", result.Reason);
        command.Parameters.AddWithValue("$received", DateTime.UtcNow.ToString("O"));
        command.ExecuteNonQuery();
        transaction.Commit();
        return result;
    }

    private int GetSyncAttempts(string eventId)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Attempts FROM SyncOutbox WHERE EventId=$id AND Status='Pending'";
        command.Parameters.AddWithValue("$id", eventId);
        var result = command.ExecuteScalar();
        return result is null or DBNull ? 0 : Convert.ToInt32(result, System.Globalization.CultureInfo.InvariantCulture);
    }

    private static PaymentLedgerEntry ReadPaymentLedgerEntry(SqliteDataReader reader) => new(
        reader.GetString(0), reader.GetString(1), reader.GetString(2), reader.GetString(3), reader.GetString(4),
        decimal.Parse(reader.GetString(5), System.Globalization.CultureInfo.InvariantCulture), reader.GetString(6),
        Enum.Parse<PaymentVerificationState>(reader.GetString(7)), reader.IsDBNull(8) ? null : reader.GetString(8),
        reader.IsDBNull(9) ? null : reader.GetString(9), reader.GetString(10), DateTime.Parse(reader.GetString(11)).ToLocalTime());

    public void AddEvent(string category, string message)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO AppEvents (OccurredAt, Category, Message) VALUES ($time, $category, $message)";
        command.Parameters.AddWithValue("$time", DateTime.UtcNow.ToString("O"));
        command.Parameters.AddWithValue("$category", category);
        command.Parameters.AddWithValue("$message", message);
        command.ExecuteNonQuery();
    }

    public IReadOnlyList<AppEvent> GetEvents(int limit = 200)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, OccurredAt, Category, Message FROM AppEvents ORDER BY Id DESC LIMIT $limit";
        command.Parameters.AddWithValue("$limit", limit);
        using var reader = command.ExecuteReader();
        var rows = new List<AppEvent>();
        while (reader.Read())
            rows.Add(new AppEvent(reader.GetInt64(0), DateTime.Parse(reader.GetString(1)).ToLocalTime(), reader.GetString(2), reader.GetString(3)));
        return rows;
    }

    public long GetLatestEventId()
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT COALESCE(MAX(Id), 0) FROM AppEvents";
        return Convert.ToInt64(command.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture);
    }

    public long GetEventCountAfter(long eventId)
    {
        if (eventId < 0) throw new ArgumentOutOfRangeException(nameof(eventId));
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM AppEvents WHERE Id > $eventId";
        command.Parameters.AddWithValue("$eventId", eventId);
        return Convert.ToInt64(command.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture);
    }

    public IReadOnlyList<StoredPackage> GetPackages()
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, Name, Price, Currency, ValidityMinutes, DownloadKbps, UploadKbps, Published FROM Packages ORDER BY Name";
        using var reader = command.ExecuteReader();
        var rows = new List<StoredPackage>();
        while (reader.Read())
            rows.Add(new StoredPackage(reader.GetInt64(0), reader.GetString(1), decimal.Parse(reader.GetString(2), System.Globalization.CultureInfo.InvariantCulture), reader.GetString(3), reader.GetInt32(4), reader.GetInt32(5), reader.GetInt32(6), reader.GetInt32(7) != 0));
        return rows;
    }

    public void SavePackage(StoredPackage item)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO Packages (Name, Price, Currency, ValidityMinutes, DownloadKbps, UploadKbps, Published) VALUES ($name, $price, $currency, $validity, $download, $upload, $published) ON CONFLICT(Name) DO UPDATE SET Price=excluded.Price, Currency=excluded.Currency, ValidityMinutes=excluded.ValidityMinutes, DownloadKbps=excluded.DownloadKbps, UploadKbps=excluded.UploadKbps, Published=excluded.Published";
        command.Parameters.AddWithValue("$name", item.Name);
        command.Parameters.AddWithValue("$price", item.Price.ToString(System.Globalization.CultureInfo.InvariantCulture));
        command.Parameters.AddWithValue("$currency", item.Currency);
        command.Parameters.AddWithValue("$validity", item.ValidityMinutes);
        command.Parameters.AddWithValue("$download", item.DownloadKbps);
        command.Parameters.AddWithValue("$upload", item.UploadKbps);
        command.Parameters.AddWithValue("$published", item.Published ? 1 : 0);
        command.ExecuteNonQuery();
    }

    public void DeletePackage(long id)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "DELETE FROM Packages WHERE Id=$id";
        command.Parameters.AddWithValue("$id", id);
        command.ExecuteNonQuery();
    }

    public void SetPreference(string key, string value)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "INSERT INTO Preferences (Key, Value) VALUES ($key, $value) ON CONFLICT(Key) DO UPDATE SET Value=excluded.Value";
        command.Parameters.AddWithValue("$key", key);
        command.Parameters.AddWithValue("$value", value);
        command.ExecuteNonQuery();
    }

    public string? GetPreference(string key)
    {
        using var connection = Open();
        using var command = connection.CreateCommand();
        command.CommandText = "SELECT Value FROM Preferences WHERE Key=$key";
        command.Parameters.AddWithValue("$key", key);
        return command.ExecuteScalar() as string;
    }

    private SqliteConnection Open()
    {
        var connection = new SqliteConnection(_connectionString);
        connection.Open();
        using var pragma = connection.CreateCommand();
        pragma.CommandText = "PRAGMA foreign_keys=ON";
        pragma.ExecuteNonQuery();
        return connection;
    }

    private static void ValidateBusinessPackage(BusinessPackage package)
    {
        if (string.IsNullOrWhiteSpace(package.BusinessId)) throw new ArgumentException("Package requires a business ID.", nameof(package));
        if (string.IsNullOrWhiteSpace(package.Name) || package.Name.Length > 100 || package.Name.Any(char.IsControl)) throw new ArgumentException("Package name is invalid.", nameof(package));
        if (package.Description is null || package.Description.Length > 500) throw new ArgumentException("Package description is invalid.", nameof(package));
        if (package.Price < 0 || package.ValidityMinutes < 1 || package.DownloadKbps < 0 || package.UploadKbps < 0 || package.DataLimitBytes < 0 || package.MaxDevices < 1)
            throw new ArgumentOutOfRangeException(nameof(package), "Package price, duration, speeds, data limit, and device count are invalid.");
        if (package.Currency.Length != 3 || package.Currency.Any(character => !char.IsAsciiLetter(character))) throw new ArgumentException("Currency must be a three-letter code.", nameof(package));
        if (package.HotspotProfile.Length > 100 || package.HotspotProfile.Any(char.IsControl)) throw new ArgumentException("Hotspot profile is invalid.", nameof(package));
    }

    private void InitializeSchema()
    {
        using var connection = Open();
        using var transaction = connection.BeginTransaction();
        using var command = connection.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = "PRAGMA user_version";
        var version = Convert.ToInt32(command.ExecuteScalar(), System.Globalization.CultureInfo.InvariantCulture);

        if (version < 1)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS AppEvents (Id INTEGER PRIMARY KEY AUTOINCREMENT, OccurredAt TEXT NOT NULL, Category TEXT NOT NULL, Message TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS Packages (Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT NOT NULL UNIQUE, Price TEXT NOT NULL, Currency TEXT NOT NULL, ValidityMinutes INTEGER NOT NULL, DownloadKbps INTEGER NOT NULL, UploadKbps INTEGER NOT NULL, Published INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE IF NOT EXISTS Preferences (Key TEXT PRIMARY KEY, Value TEXT NOT NULL);
                PRAGMA user_version = 1;
                """;
            command.ExecuteNonQuery();
            version = 1;
        }

        if (version < 2)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS RegisteredDevices (
                    Id TEXT PRIMARY KEY,
                    Address TEXT NOT NULL UNIQUE,
                    Hostname TEXT NOT NULL,
                    MacAddress TEXT NOT NULL,
                    DeviceType TEXT NOT NULL,
                    Notes TEXT NOT NULL,
                    RegisteredAt TEXT NOT NULL
                );
                PRAGMA user_version = 2;
                """;
            command.ExecuteNonQuery();
        }

        if (version < 3)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS Businesses (
                    Id TEXT PRIMARY KEY,
                    Name TEXT NOT NULL UNIQUE,
                    Currency TEXT NOT NULL,
                    CreatedAt TEXT NOT NULL
                );
                INSERT OR IGNORE INTO Businesses (Id, Name, Currency, CreatedAt)
                VALUES ('local-default', 'Local Business', 'KES', datetime('now'));
                CREATE TABLE IF NOT EXISTS BusinessPackages (
                    Id INTEGER PRIMARY KEY AUTOINCREMENT,
                    BusinessId TEXT NOT NULL REFERENCES Businesses(Id) ON DELETE CASCADE,
                    Name TEXT NOT NULL,
                    Description TEXT NOT NULL DEFAULT '',
                    Price TEXT NOT NULL,
                    Currency TEXT NOT NULL,
                    ValidityMinutes INTEGER NOT NULL,
                    DownloadKbps INTEGER NOT NULL,
                    UploadKbps INTEGER NOT NULL,
                    DataLimitBytes INTEGER,
                    MaxDevices INTEGER NOT NULL DEFAULT 1,
                    HotspotProfile TEXT NOT NULL DEFAULT '',
                    RouterAddress TEXT,
                    IsActive INTEGER NOT NULL DEFAULT 0,
                    UNIQUE(BusinessId, Name)
                );
                INSERT OR IGNORE INTO BusinessPackages (BusinessId, Name, Description, Price, Currency, ValidityMinutes, DownloadKbps, UploadKbps, MaxDevices, HotspotProfile, IsActive)
                SELECT 'local-default', Name, '', Price, Currency, ValidityMinutes, DownloadKbps, UploadKbps, 1, '', Published
                FROM Packages;
                PRAGMA user_version = 3;
                """;
            command.ExecuteNonQuery();
        }

        if (version < 4)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS SyncOutbox (
                    EventId TEXT PRIMARY KEY,
                    BusinessId TEXT NULL REFERENCES Businesses(Id) ON DELETE SET NULL,
                    EventType TEXT NOT NULL,
                    Payload TEXT NOT NULL,
                    CreatedAt TEXT NOT NULL,
                    Attempts INTEGER NOT NULL DEFAULT 0,
                    NextAttemptAt TEXT NOT NULL,
                    Status TEXT NOT NULL,
                    LastError TEXT NULL
                );
                PRAGMA user_version = 4;
                """;
            command.ExecuteNonQuery();
        }

        if (version < 5)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS PaymentOrders (
                    TransactionId TEXT PRIMARY KEY,
                    BusinessId TEXT NOT NULL REFERENCES Businesses(Id),
                    CustomerId TEXT NOT NULL,
                    PackageId TEXT NOT NULL,
                    RouterId TEXT NOT NULL,
                    Amount TEXT NOT NULL,
                    Currency TEXT NOT NULL,
                    State TEXT NOT NULL,
                    ProviderReference TEXT NULL,
                    CallbackId TEXT NULL,
                    LastReason TEXT NOT NULL,
                    CreatedAt TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS ProviderCallbacks (
                    Provider TEXT NOT NULL,
                    CallbackId TEXT NOT NULL,
                    TransactionId TEXT NOT NULL,
                    State TEXT NOT NULL,
                    Reason TEXT NOT NULL,
                    ReceivedAt TEXT NOT NULL,
                    PRIMARY KEY (Provider, CallbackId)
                );
                PRAGMA user_version = 5;
                """;
            command.ExecuteNonQuery();
        }

        if (version < 6)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS DeviceObservations (
                    Address TEXT PRIMARY KEY,
                    Hostname TEXT NOT NULL,
                    MacAddress TEXT NOT NULL,
                    Status TEXT NOT NULL,
                    LatencyMs INTEGER NULL,
                    FirstSeen TEXT NOT NULL,
                    LastSeen TEXT NOT NULL,
                    SeenCount INTEGER NOT NULL DEFAULT 1
                );
                PRAGMA user_version = 6;
                """;
            command.ExecuteNonQuery();
        }

        if (version < 7)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS Customers (
                    Id TEXT PRIMARY KEY,
                    BusinessId TEXT NOT NULL REFERENCES Businesses(Id) ON DELETE CASCADE,
                    Name TEXT NOT NULL,
                    Phone TEXT NOT NULL,
                    Email TEXT NULL,
                    RouterAddress TEXT NULL,
                    Status TEXT NOT NULL DEFAULT 'Active',
                    CreatedAt TEXT NOT NULL,
                    UNIQUE(BusinessId, Phone)
                );
                CREATE TABLE IF NOT EXISTS Vouchers (
                    Id TEXT PRIMARY KEY,
                    BusinessId TEXT NOT NULL REFERENCES Businesses(Id) ON DELETE CASCADE,
                    PackageId INTEGER NOT NULL REFERENCES BusinessPackages(Id),
                    CustomerId TEXT NULL REFERENCES Customers(Id) ON DELETE SET NULL,
                    Code TEXT NOT NULL UNIQUE,
                    Username TEXT NOT NULL,
                    Password TEXT NOT NULL,
                    CreatedAt TEXT NOT NULL,
                    ExpiresAt TEXT NOT NULL,
                    Status TEXT NOT NULL DEFAULT 'Generated'
                );
                CREATE INDEX IF NOT EXISTS IX_Vouchers_BusinessPackage ON Vouchers(BusinessId, PackageId);
                CREATE INDEX IF NOT EXISTS IX_Customers_Business ON Customers(BusinessId);
                PRAGMA user_version = 7;
                """;
            command.ExecuteNonQuery();
        }

        if (version < 8)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS MonitoringTargets (
                    Id TEXT PRIMARY KEY,
                    Name TEXT NOT NULL,
                    Target TEXT NOT NULL,
                    Kind TEXT NOT NULL,
                    IntervalSeconds INTEGER NOT NULL,
                    LatencyThresholdMs REAL NULL,
                    PacketLossThresholdPercent REAL NULL,
                    Enabled INTEGER NOT NULL DEFAULT 1,
                    CreatedAt TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS MonitoringSamples (
                    Id INTEGER PRIMARY KEY AUTOINCREMENT,
                    TargetId TEXT NOT NULL REFERENCES MonitoringTargets(Id) ON DELETE CASCADE,
                    CapturedAt TEXT NOT NULL,
                    Success INTEGER NOT NULL,
                    LatencyMs REAL NULL,
                    PacketLossPercent REAL NULL,
                    DownloadMbps REAL NULL,
                    UploadMbps REAL NULL,
                    Detail TEXT NULL
                );
                CREATE TABLE IF NOT EXISTS MonitoringAlerts (
                    Id INTEGER PRIMARY KEY AUTOINCREMENT,
                    TargetId TEXT NOT NULL REFERENCES MonitoringTargets(Id) ON DELETE CASCADE,
                    OpenedAt TEXT NOT NULL,
                    RecoveredAt TEXT NULL,
                    Severity TEXT NOT NULL,
                    Message TEXT NOT NULL,
                    Acknowledged INTEGER NOT NULL DEFAULT 0
                );
                CREATE INDEX IF NOT EXISTS IX_MonitoringSamples_TargetTime ON MonitoringSamples(TargetId, CapturedAt);
                CREATE INDEX IF NOT EXISTS IX_MonitoringAlerts_TargetOpen ON MonitoringAlerts(TargetId, RecoveredAt);
                PRAGMA user_version = 8;
                """;
            command.ExecuteNonQuery();
        }

        if (version < 9)
        {
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS ConnectorCommands (
                    CommandId TEXT PRIMARY KEY,
                    AgentId TEXT NOT NULL,
                    RouterId TEXT NOT NULL,
                    CommandType TEXT NOT NULL,
                    Payload TEXT NOT NULL,
                    Status TEXT NOT NULL,
                    Result TEXT NULL,
                    Error TEXT NULL,
                    StartedAt TEXT NOT NULL,
                    CompletedAt TEXT NULL
                );
                CREATE INDEX IF NOT EXISTS IX_ConnectorCommands_Status ON ConnectorCommands(Status, StartedAt);
                PRAGMA user_version = 9;
                """;
            command.ExecuteNonQuery();
        }

        transaction.Commit();
    }
}