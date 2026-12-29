import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ليبتس كارد', short_name: 'ليبتس كارد', lang: 'ar', dir: 'rtl', start_url: '/', display: 'standalone', background_color: '#0B1122', theme_color: '#0B1122',
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
  };
}
