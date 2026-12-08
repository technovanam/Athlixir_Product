/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Old video-analysis pages were removed; send old links somewhere useful.
  async redirects() {
    return [
      { source: '/history', destination: '/sleeve/progress', permanent: false },
      { source: '/evolution', destination: '/sleeve/progress', permanent: false },
      { source: '/copilot', destination: '/sleeve/assistant', permanent: false },
      ...['/biomechanics', '/injury-risk', '/recommendations', '/reports', '/report/:id', '/analysis/:id', '/admin/:path*']
        .map((source) => ({ source, destination: '/dashboard', permanent: false })),
    ];
  },
  eslint: {
    ignoreDuringBuilds: true,
    dirs: ['app'],
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;
