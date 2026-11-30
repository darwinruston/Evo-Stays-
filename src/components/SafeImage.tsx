"use client";

import { useState } from "react";

// A photo that says so plainly when this device cannot draw it, instead of the
// browser's own broken-image icon (a small question mark). The usual cause is
// an iPhone photo kept in Apple's HEIC format, which only Apple devices can
// show: it is still saved, and the link opens or downloads the original.
//
// Give it a gallery name to let it be tapped to see full size, swiping through
// the others of that name (see PhotoViewer). The caption shows above it there.
export function SafeImage({
  src,
  alt,
  className,
  gallery,
  caption,
}: {
  src: string;
  alt: string;
  className?: string;
  gallery?: string;
  caption?: string;
}) {
  const [broken, setBroken] = useState(false);

  if (broken) {
    return (
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        className={`flex flex-col items-center justify-center gap-1 bg-zinc-100 px-2 text-center text-xs text-zinc-600 ${className ?? ""}`}
      >
        <span>Photo saved</span>
        <span className="underline underline-offset-2">This device cannot show it. Open it</span>
      </a>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className={gallery ? `${className ?? ""} cursor-zoom-in` : className}
      data-gallery={gallery}
      data-caption={caption}
      role={gallery ? "button" : undefined}
      tabIndex={gallery ? 0 : undefined}
      onError={() => setBroken(true)}
    />
  );
}
