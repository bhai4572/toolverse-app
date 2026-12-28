'use client';

import React, { useEffect, useRef } from 'react';
import { ADSTERRA_NATIVE } from './adConfig';
import { useAdsPathname, useSkipAds } from './useSkipAds';

interface AdsterraNativeProps {
  className?: string;
}

/**
 * Adsterra Native banner — script + container div (exact Adsterra snippet).
 */
export function AdsterraNative({ className = '' }: AdsterraNativeProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const skip = useSkipAds();
  const pathname = useAdsPathname();

  useEffect(() => {
    if (skip) return;

    const wrap = wrapRef.current;
    if (!wrap) return;

    wrap.replaceChildren();

    const container = document.createElement('div');
    container.id = ADSTERRA_NATIVE.containerId;
    wrap.appendChild(container);

    const script = document.createElement('script');
    script.async = true;
    script.dataset.cfasync = 'false';
    script.src = ADSTERRA_NATIVE.scriptSrc;
    wrap.appendChild(script);

    return () => {
      wrap.replaceChildren();
    };
  }, [skip, pathname]);

  if (skip) return null;

  return (
    <div
      ref={wrapRef}
      className={`adsterra-native my-6 min-h-[90px] w-full ${className}`}
      data-ad-label="Native banner"
      aria-label="Sponsored content"
    />
  );
}

