"use client";

import { useEffect, useState, useTransition } from "react";
import { currentSubscription, enablePush, isIos, isStandalone, pushSupported } from "@/lib/pushClient";
import { button, card } from "@/lib/ui";

// The browser's own "install this app" prompt, which Chrome and Edge hand
// over as an event. Safari on iPhone has no such thing and needs the steps
// spelled out instead.
type InstallEvent = Event & { prompt: () => Promise<void> };

// Set once someone has answered on this device, either way. It holds the latest
// office reminder they had seen by then, so a newer one asks again. The
// screenshot scripts set it too (scripts/marketing).
const ASKED_KEY = "evo-alerts-asked";

function answeredAt(): number | null {
  try {
    const stored = localStorage.getItem(ASKED_KEY);
    return stored === null ? null : Number(stored) || 0;
  } catch {
    return null;
  }
}

function remember(remindedAt: number) {
  try {
    localStorage.setItem(ASKED_KEY, String(remindedAt || 1));
  } catch {
    // They'll simply be asked again next time.
  }
}

// Pops up on the page for anyone who hasn't been asked on this device yet:
// allow notifications? The phone's own permission box only opens from a tap,
// so this is what gets that tap. On an iPhone that isn't on the home screen,
// where notifications can't be allowed yet, it says how to get there.
export function AlertsPrompt({
  publicKey,
  // When the office last asked this person to check their alerts, if ever.
  remindedAt = 0,
}: {
  publicKey: string | null;
  remindedAt?: number;
}) {
  const [show, setShow] = useState<"ask" | "install-first" | null>(null);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);

    let cancelled = false;
    (async () => {
      const answered = answeredAt();
      const reminded = remindedAt > 0 && remindedAt > (answered ?? 0);
      if (!publicKey || (answered !== null && !reminded)) return;
      if (isIos() && !isStandalone()) {
        if (!cancelled) setShow("install-first");
        return;
      }
      // Someone who allowed them and then switched them off is left alone,
      // unless the office has asked since.
      if (!pushSupported() || Notification.permission === "denied") return;
      if (Notification.permission === "granted" && !reminded) return;
      const sub = await Promise.race([
        currentSubscription(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      if (!cancelled && !sub) setShow("ask");
    })();

    return () => {
      cancelled = true;
      window.removeEventListener("beforeinstallprompt", onPrompt);
    };
  }, [publicKey, remindedAt]);

  function close() {
    remember(remindedAt);
    setShow(null);
  }

  function allow() {
    setMessage(null);
    startTransition(async () => {
      const outcome = await enablePush(publicKey!);
      remember(remindedAt);
      setMessage(outcome.ok ? "Notifications are on for this device." : outcome.error);
    });
  }

  function install() {
    if (!installEvent) return;
    startTransition(async () => {
      await installEvent.prompt();
      setInstallEvent(null);
    });
  }

  if (!show) return null;

  // Not a modal: the welcome tour, which is one, sits over it until it's done.
  return (
    <div
      role="dialog"
      aria-labelledby="alerts-prompt-title"
      data-alerts-prompt
      className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-50 sm:left-auto sm:right-4 sm:w-96"
    >
      <div className={card("flex flex-col gap-3 border border-black/10 p-4 shadow-2xl")}>
        <p id="alerts-prompt-title" className="text-base font-semibold">
          {show === "ask" ? "Allow notifications?" : "Get notifications on your iPhone"}
        </p>

        {message ? (
          <p role="status" className="text-sm text-zinc-600">
            {message}
          </p>
        ) : (
          <p className="text-sm text-zinc-600">
            {show === "ask"
              ? "Get an alert on this device the moment something changes, even when the app is closed."
              : "Tap the Share button in Safari, then Add to Home Screen. Open Evo Stays from that icon and allow notifications."}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {show === "ask" && !message && (
            <button type="button" onClick={allow} disabled={pending} className={button("primary", "sm")}>
              {pending ? "Turning on…" : "Allow notifications"}
            </button>
          )}
          {installEvent && (
            <button type="button" onClick={install} disabled={pending} className={button("secondary", "sm")}>
              Add to home screen
            </button>
          )}
          <button type="button" onClick={close} className={button("ghost", "sm")}>
            {message || show === "install-first" ? "Close" : "Not now"}
          </button>
        </div>
      </div>
    </div>
  );
}
