// Loaded with --import before the app, so the libraries it watches are patched as they load. Does nothing unless an OTLP endpoint is set.
export {};

if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  // The synchronous hook runs in the app's own thread, which Node 26 supports.
  const { register } = await import('import-in-the-middle/register-hooks.mjs');
  register();
  const [{ NodeSDK }, { OTLPTraceExporter }, { HttpInstrumentation }, { PgInstrumentation }, { UndiciInstrumentation }, { FastifyOtelInstrumentation }] = await Promise.all([
    import('@opentelemetry/sdk-node'), import('@opentelemetry/exporter-trace-otlp-http'), import('@opentelemetry/instrumentation-http'),
    import('@opentelemetry/instrumentation-pg'), import('@opentelemetry/instrumentation-undici'), import('@fastify/otel'),
  ]);
  new NodeSDK({
    serviceName: process.env.OTEL_SERVICE_NAME || 'testsite',
    traceExporter: new OTLPTraceExporter(),
    instrumentations: [
      new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => req.url === '/health' || !!req.url?.startsWith('/assets/') }),
      new UndiciInstrumentation(), new PgInstrumentation(), new FastifyOtelInstrumentation({ registerOnInitialization: true }),
    ],
  }).start();
  // shortcut: spans of the last few seconds are lost when the container stops; call sdk.shutdown() on SIGTERM if that matters.
}
