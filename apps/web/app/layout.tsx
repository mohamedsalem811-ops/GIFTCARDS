import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { ShopProvider } from '@/components/shop';

export const metadata: Metadata = {
  title: { default: 'ليبتس كارد، بطاقات الألعاب والتطبيقات بالدينار', template: '%s | ليبتس كارد' },
  description: 'بطاقات PlayStation وApple وSteam وPUBG وغيرها بالدينار الليبي. ادفع ببطاقتك المصرفية ولا محفظتك، والكود يوصلك أول ما يتأكد الدفع.',
  applicationName: 'Leptis Card',
};
export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#0B1122' }, { media: '(prefers-color-scheme: light)', color: '#F5F7FB' }],
};

// Runs before the first paint, so the page never flashes in the wrong colours.
const theme = `try{var t=localStorage.getItem('theme')}catch(e){}document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')`;

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: theme }} /></head>
      <body><ShopProvider supportUrl={process.env.SUPPORT_URL || null}>{children}</ShopProvider></body>
    </html>
  );
}
