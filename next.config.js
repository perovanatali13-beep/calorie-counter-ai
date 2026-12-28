// Номер сборки. Через process.env его наследуют дочерние процессы сборки,
// поэтому в клиентском и серверном коде он одинаковый.
process.env.APP_BUILD ??= String(Date.now());

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: { APP_BUILD: process.env.APP_BUILD },
};

module.exports = nextConfig;
