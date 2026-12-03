"use client";

import { useEffect, useRef, useState } from "react";
import { EvoTick } from "@/components/EvoTick";
import type { TourShape, TourSlide } from "@/lib/tour";
import { button } from "@/lib/ui";

// How far a finger has to travel across a picture to count as a swipe.
const SWIPE = 50;

// The frame each shape of picture sits in. Office pictures come in two: a tall
// one for phones and a wide one for anything bigger. A tall one is narrowed on
// a short screen, so the words and buttons stay in view under it.
const TALL = "aspect-[390/460] max-w-[max(12rem,min(21rem,calc((100dvh-22.5rem)*390/460)))]";
const FRAME: Record<TourShape, string> = {
  phone: TALL,
  screen: `${TALL} sm:aspect-[16/10] sm:max-w-none`,
};

// The welcome tour (see src/lib/tour.ts), one slide at a time. Opens by itself
// for somebody new, or from a button on their profile page. Skipping it counts
// as having seen it.
export function Tour({
  slides,
  shape,
  autoOpen = false,
  trigger,
  seen,
}: {
  slides: TourSlide[];
  shape: TourShape;
  autoOpen?: boolean;
  // The label of a button that opens it. Without one there is no button.
  trigger?: string;
  // Remembers that this person has seen it.
  seen: () => Promise<void>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const forward = useRef<HTMLButtonElement>(null);
  const touch = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);

  const last = slides.length - 1;
  const at = Math.min(index, last);

  function show() {
    setIndex(0);
    setOpen(true);
  }

  useEffect(() => {
    if (!autoOpen) return;
    // A moment later, so the page behind has drawn first.
    const timer = setTimeout(() => setOpen(true), 150);
    return () => clearTimeout(timer);
  }, [autoOpen]);

  useEffect(() => {
    if (!open || dialog.current?.open) return;
    dialog.current?.showModal();
    forward.current?.focus();
  }, [open]);

  function go(step: number) {
    setIndex(Math.max(0, Math.min(last, at + step)));
  }

  function closed() {
    setOpen(false);
    // If this doesn't save, the tour is simply offered again next time.
    seen().catch(() => {});
  }

  if (slides.length === 0) return null;
  const slide = slides[at];

  return (
    <>
      {trigger && (
        <button type="button" onClick={show} className={`w-fit ${button("secondary", "sm")}`}>
          {trigger}
        </button>
      )}
      {open && (
        <dialog
          ref={dialog}
          onClose={closed}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") go(1);
            if (e.key === "ArrowLeft") go(-1);
          }}
          aria-labelledby="tour-title"
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none flex-col bg-surface p-0 text-foreground backdrop:bg-zinc-950/50 open:flex sm:m-auto sm:h-fit sm:max-h-[calc(100dvh-2rem)] sm:max-w-2xl sm:rounded-2xl sm:shadow-2xl"
        >
          <div className="flex shrink-0 items-center justify-between gap-4 px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-3 sm:px-6 sm:pt-4">
            <p className="flex items-center gap-3 text-sm text-zinc-500">
              <EvoTick className="h-5 w-auto" />
              <span aria-live="polite">
                {at + 1} of {slides.length}
              </span>
            </p>
            <button type="button" onClick={() => dialog.current?.close()} className={button("ghost", "sm")}>
              Skip tour
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 sm:px-6">
            <div
              className="flex shrink-0 justify-center rounded-xl bg-teal-50 p-4"
              onTouchStart={(e) => {
                touch.current = e.touches[0].clientX;
              }}
              onTouchEnd={(e) => {
                if (touch.current === null) return;
                const moved = e.changedTouches[0].clientX - touch.current;
                touch.current = null;
                if (Math.abs(moved) > SWIPE) go(moved < 0 ? 1 : -1);
              }}
            >
              <div className={`w-full overflow-hidden rounded-lg border border-black/10 bg-surface shadow-sm ${FRAME[shape]}`}>
                {/* All of them are in the page, so the next is already there
                    when it is asked for. */}
                {slides.map((s, i) => (
                  <picture key={s.image} className={i === at ? "block h-full w-full" : "hidden"}>
                    {shape === "screen" && <source media="(min-width: 640px)" srcSet={`/tour/${s.image}-wide.webp`} />}
                    <img src={`/tour/${s.image}.webp`} alt={s.alt} className="h-full w-full object-cover object-top" />
                  </picture>
                ))}
              </div>
            </div>
            <div className="shrink-0 py-4 text-center sm:min-h-32">
              <h2 id="tour-title" className="text-xl font-semibold tracking-tight">
                {slide.title}
              </h2>
              <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-zinc-600">{slide.text}</p>
            </div>
          </div>

          <div className="shrink-0 border-t border-black/5 px-5 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
            <div className="flex justify-center gap-1" aria-label="Slides">
              {slides.map((s, i) => (
                <button
                  key={s.image}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Slide ${i + 1}: ${s.title}`}
                  aria-current={i === at ? "step" : undefined}
                  className="p-1"
                >
                  <span className={`block h-1.5 rounded-full transition-all ${i === at ? "w-5 bg-teal-700" : "w-1.5 bg-black/15"}`} />
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between gap-3">
              <button type="button" onClick={() => go(-1)} className={`${button("secondary", "md")} ${at === 0 ? "invisible" : ""}`}>
                Back
              </button>
              <button
                ref={forward}
                type="button"
                onClick={() => (at === last ? dialog.current?.close() : go(1))}
                className={`min-w-32 ${button("primary", "md")}`}
              >
                {at === last ? "Get started" : "Next"}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
