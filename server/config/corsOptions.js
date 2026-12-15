const DEFAULT_FRONTEND_ORIGINS = [
  'https://qr-handling-client.vercel.app',
  'https://qr-handling-client-git-main-ashishkhadge-2768s-projects.vercel.app',
];

export const getUserConfiguredOrigins = () =>
  [
    ...(process.env.CLIENT_URL || '').split(','),
    ...(process.env.PUBLIC_APP_URL || '').split(','),
  ]
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);

export const getConfiguredOrigins = () =>
  Array.from(new Set([...DEFAULT_FRONTEND_ORIGINS, ...getUserConfiguredOrigins()]));

export const buildCorsOptions = () => {
  const userConfigured = getUserConfiguredOrigins();
  const nonLocalUserConfigured = userConfigured.filter(
    (u) => !/localhost|127\.0\.0\.1/i.test(u)
  );
  const configured = getConfiguredOrigins();

  return {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (configured.includes('*')) return callback(null, true);

      const cleanOrigin = origin.replace(/\/$/, '');
      if (nonLocalUserConfigured.length === 0 || configured.includes(cleanOrigin)) {
        return callback(null, true);
      }

      if (/^https:\/\/qr-handling-client[\w-]*\.vercel\.app$/i.test(cleanOrigin)) {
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
