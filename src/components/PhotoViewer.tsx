"use client";

import { useEffect, useRef, useState } from "react";

// Full-screen photos. Any picture marked with data-gallery (see SafeImage)
// opens here when tapped, together with the others on the page in the same
// gallery, so before and after photos can be swiped through one by one.
//
// The swiping is the browser's own sideways scrolling, snapping to each photo,
// so it feels like the phone's photo app. Arrows and arrow keys do the same.
type Photo = { src: string; alt: string; caption: string };

export function PhotoViewer() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function open(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLImageElement) || !target.dataset.gallery) return false;
      // Only what can be seen: a folded-away section keeps its photos to itself.
      const all = [...document.querySelectorAll<HTMLImageElement>("img[data-gallery]")].filter(
        (img) => img.dataset.gallery === target.dataset.gallery && img.getClientRects().length > 0,
      );
      setIndex(all.indexOf(target));
      setPhotos(
        all.map((img) => ({ src: img.getAttribute("src") ?? "", alt: img.alt, caption: img.dataset.caption ?? "" })),
      );
      return true;
    }
    function onClick(event: MouseEvent) {
      open(event.target);
    }
    function onKeyDown(event: KeyboardEvent) {
      if ((event.key === "Enter" || event.key === " ") && open(event.target)) event.preventDefault();
    }
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  // Open on the photo that was tapped, without scrolling past the others.
  useEffect(() => {
    if (photos.length === 0 || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    const el = strip.current;
    if (el) el.scrollTo({ left: index * el.clientWidth, behavior: "instant" });
    // Only when it opens: afterwards the index follows the scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos]);

  function show(next: number) {
    const el = strip.current;
    if (!el || next < 0 || next >= photos.length) return;
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  }

  const caption = photos[index]?.caption;

  return (
    <dialog
      ref={dialog}
      aria-label="Photos"
      onClose={() => setPhotos([])}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") show(index - 1);
        if (e.key === "ArrowRight") show(index + 1);
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden border-0 bg-black p-0 text-white"
    >
      {photos.length > 0 && (
        <div className="relative flex h-full flex-col">
          <div className="flex items-center justify-between gap-3 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-2 text-sm">
            <span aria-live="polite">
              {index + 1} of {photos.length}
              {caption ? ` · ${caption}` : ""}
            </span>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="rounded-md border border-white/30 px-3 py-1.5 font-medium hover:bg-white/10"
            >
              Close
            </button>
          </div>

          <div
            ref={strip}
            onScroll={(e) => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
            className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden pb-[env(safe-area-inset-bottom)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {photos.map((photo, i) => (
              <div key={`${photo.src}-${i}`} className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center p-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.src} alt={photo.alt} className="max-h-full max-w-full object-contain" />
              </div>
            ))}
          </div>

          {photos.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous photo"
                onClick={() => show(index - 1)}
                disabled={index === 0}
                className="absolute top-1/2 left-2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-xl hover:bg-black/80 disabled:opacity-0"
              >
                ‹
              </button>
              <button
                type="button"
                aria-label="Next photo"
                onClick={() => show(index + 1)}
                disabled={index === photos.length - 1}
                className="absolute top-1/2 right-2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-xl hover:bg-black/80 disabled:opacity-0"
              >
                ›
              </button>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}
