import React, { memo, useLayoutEffect, useRef, useState } from 'react';

interface OptimizedImageProps {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  wrapperClassName?: string;
  priority?: boolean;
  onClick?: () => void;
  title?: string;
  fallback?: React.ReactNode;
}

export const OptimizedImage = memo(function OptimizedImage({
  src,
  alt,
  width,
  height,
  className = '',
  wrapperClassName = '',
  priority = false,
  onClick,
  title,
  fallback,
}: OptimizedImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const isDataUri = src.startsWith('data:');
  const [loaded, setLoaded] = useState(isDataUri);
  const [errored, setErrored] = useState(false);

  useLayoutEffect(() => {
    setErrored(false);
    if (isDataUri) {
      setLoaded(true);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src, isDataUri]);

  if (errored && fallback) {
    return <>{fallback}</>;
  }

  const hasExplicitCursor = /\bcursor-/.test(wrapperClassName);
  const interactionCursor = hasExplicitCursor
    ? ''
    : onClick
      ? 'cursor-pointer'
      : 'cursor-default';

  return (
    <div
      className={`relative overflow-hidden ${interactionCursor} ${wrapperClassName}`}
      onClick={onClick}
      title={title}
    >
      {!loaded && !errored && (
        <div
          aria-hidden="true"
          className="absolute inset-0 skeleton-shimmer pointer-events-none"
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={priority || isDataUri ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        onLoad={() => setLoaded(true)}
        onError={() => setErrored(true)}
        className={`${isDataUri ? '' : 'transition-opacity duration-200'} ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${className}`}
      />
    </div>
  );
});
