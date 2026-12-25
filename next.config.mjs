/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['sqlite3'],
  async redirects() {
    return [
      {
        source: '/:path((?!api(?:/|$)).*)',
        has: [
          {
            type: 'host',
            value: 'fnr.clubdeleonesmachali.cl',
          },
        ],
        destination: 'https://fnr.bastiascid.cl/:path',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
