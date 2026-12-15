export const getConfiguredOrigins = () =>
  [
    ...(process.env.CLIENT_URL || '').split(','),
    ...(process.env.PUBLIC_APP_URL || '').split(','),
  ]
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);

export const buildCorsOptions = () => {
  const configured = getConfiguredOrigins();
  const nonLocalConfigured = configured.filter((u) => !/localhost|127\.0\.0\.1/i.test(u));

  return {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (configured.includes('*')) return callback(null, true);

      const cleanOrigin = origin.replace(/\/$/, '');
      if (nonLocalConfigured.length === 0 || configured.includes(cleanOrigin)) {
        return callback(null, true);
      }

      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(cleanOrigin)) {
        return callback(null, true);
      }

      return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: true,
  };
};
