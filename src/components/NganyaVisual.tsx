import { useState } from 'react';
import { BusFront } from 'lucide-react';

interface NganyaVisualProps {
  name: string;
  plate: string;
  sacco: string;
  photoUrl: string;
  accentColor: string;
  className?: string;
}

export function NganyaVisual({
  name,
  plate,
  sacco,
  photoUrl,
  accentColor,
  className = 'h-40 w-full',
}: NganyaVisualProps) {
  const [imgError, setImgError] = useState(false);

  if (photoUrl && !imgError) {
    return (
      <div className={`relative overflow-hidden bg-slate-900 ${className}`}>
        <img
          src={photoUrl}
          alt={`${name} (${plate}) nganya`}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="h-full w-full object-cover"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/15 to-transparent" />
        <div className="absolute bottom-2.5 left-3 right-3 flex items-end justify-between text-white">
          <div>
            <p className="font-display text-base font-bold leading-tight">
              {name}
            </p>
            <p className="text-xs text-slate-200">{sacco}</p>
          </div>
          <span className="font-mono text-xs font-semibold tracking-wide text-white/95 tabular-nums">
            {plate}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative flex flex-col justify-between overflow-hidden p-4 text-white ${className}`}
      style={{
        background: `linear-gradient(135deg, ${accentColor} 0%, #0f172a 100%)`,
      }}
    >
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs font-semibold tracking-wider text-white/90 tabular-nums">
          {plate}
        </span>
        <BusFront className="h-5 w-5 text-white/80" aria-hidden="true" />
      </div>
      <div>
        <p className="font-display text-xl font-bold tracking-tight">{name}</p>
        <p className="text-xs text-slate-200">{sacco}</p>
      </div>
    </div>
  );
}
