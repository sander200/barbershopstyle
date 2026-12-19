import { useState } from 'react';
import { Scissors } from 'lucide-react';

interface AvatarImageProps {
  src: string;
  alt: string;
  fallbackLabel?: string;
  variant?: 'avatar' | 'hero';
  priority?: boolean;
  className?: string;
}

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/);
  if (parts.length === 0 || !parts[0]) return 'BS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AvatarImage({
  src,
  alt,
  fallbackLabel = 'Barbershopstyle',
  variant = 'avatar',
  priority = false,
  className = '',
}: AvatarImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    if (variant === 'hero') {
      return (
        <div
          className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F6F8FC] via-blue-50/60 to-red-50/40 text-slate-600 p-8 ${className}`}
          role="img"
          aria-label={alt}
        >
          <Scissors className="w-10 h-10 text-[#C82333] mb-3" aria-hidden="true" />
          <p className="text-sm font-medium text-[#132B54]">{fallbackLabel}</p>
        </div>
      );
    }

    return (
      <div
        className={`flex items-center justify-center bg-[#EEF3FA] text-[#132B54] font-semibold tracking-tight select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        {getInitials(fallbackLabel)}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={priority || variant === 'hero' ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority || variant === 'hero' ? 'high' : undefined}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
