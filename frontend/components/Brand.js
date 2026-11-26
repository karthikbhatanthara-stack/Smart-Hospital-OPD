import Link from 'next/link';
import { HeartPulse } from 'lucide-react';

export default function Brand({ href = '/', subtitle = 'Queue Management', tone = 'default' }) {
  const content = (
    <>
      <span className="brand__mark" aria-hidden="true">
        <HeartPulse />
      </span>
      <span>
        Smart Hospital OPD
        <span className="brand__sub" style={tone === 'light' ? { color: 'rgba(255,255,255,0.68)' } : undefined}>
          {subtitle}
        </span>
      </span>
    </>
  );

  if (!href) return <span className="brand">{content}</span>;

  return (
    <Link href={href} className="brand">
      {content}
    </Link>
  );
}
