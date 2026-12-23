using MatrixConnector.Worker;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(options => options.ServiceName = "MATRIX Router Connector");
builder.Services.AddHostedService<Worker>();

var host = builder.Build();
host.Run();
