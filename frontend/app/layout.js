import { Inter, Plus_Jakarta_Sans } from 'next/font/google';

import Toaster from '../components/Toaster';
import '../styles/globals.css';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter'
});

const display = Plus_Jakarta_Sans({
  subsets: ['latin'],
  display: 'swap',
  weight: ['600', '700', '800'],
  variable: '--font-display'
});

export const metadata = {
  title: {
    default: 'Smart Hospital OPD & Queue Management System',
    template: '%s | Smart Hospital OPD'
  },
  description:
    'Book OPD appointments, get a token and follow your live queue position at the hospital.'
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#047857'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${inter.variable} ${display.variable}`}>
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
