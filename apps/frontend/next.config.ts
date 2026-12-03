import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@routesphere/shared-types', '@routesphere/api-contracts'],
};

export default nextConfig;
