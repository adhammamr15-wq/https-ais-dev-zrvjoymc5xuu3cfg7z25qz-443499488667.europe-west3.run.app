import { UtensilsCrossed } from 'lucide-react';
import { useState } from 'react';

export function ImageWithFallback({
  src,
  alt,
  className = '',
  containerClassName = '',
}: {
  src?: string;
  alt: string;
  className?: string;
  containerClassName?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F1EFEA] via-[#E9E5DC] to-[#DFD9CC] text-[#7D7568] ${containerClassName || className}`}
        role="img"
        aria-label={alt}
      >
        <UtensilsCrossed className="w-7 h-7 opacity-60 mb-1.5" strokeWidth={1.6} />
        <span className="text-xs font-medium px-3 text-center line-clamp-1">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      loading="lazy"
    />
  );
}
