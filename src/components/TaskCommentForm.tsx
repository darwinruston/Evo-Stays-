"use client";

import { useRef, useState, useTransition } from "react";
import { Avatar } from "@/components/Avatar";
import type { ActionResult } from "@/lib/actionResult";
import { findMentions, type Mentionable } from "@/lib/richText";
import { TASK_COMMENT_MAX } from "@/lib/tasks";
import { button, card, inputCompact } from "@/lib/ui";

// The "@..." being typed just before the cursor, if there is one: where its @ is
// and what has been typed after it (a first name, perhaps part of a surname).
function mentionBeingTyped(text: string, cursor: number): { at: number; query: string } | null {
  const match = /(?:^|[\s([{"',;:])@([^\s@]{0,30}(?: [^\s@]{0,30})?)$/.exec(text.slice(0, cursor));
  return match ? { at: cursor - match[1].length - 1, query: match[1].toLowerCase() } : null;
}

// Adds an update to a task. Typing @ offers the team, and whoever is named is
// told they are needed. Clears itself once saved, and keeps what was typed if
// the server turns it down.
export function TaskCommentForm({
  action,
  people,
  id = "task-update",
  initialValue = "",
  submitLabel = "Add update",
  pendingLabel = "Adding…",
  onDone,
  onCancel,
}: {
  action: (formData: FormData) => Promise<ActionResult>;
  // Who can be mentioned: the office team, without the person typing.
  people: Mentionable[];
  id?: string;
  // Set when changing an update that is already there.
  initialValue?: string;
  submitLabel?: string;
  pendingLabel?: string;
  // Called once the server has accepted it.
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(initialValue);
  const [cursor, setCursor] = useState(initialValue.length);
  const [highlighted, setHighlighted] = useState(0);
  // The @ whose list was closed with Escape, so it doesn't spring back.
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const typing = mentionBeingTyped(text, cursor);
  const offered =
    typing && typing.at !== dismissed
      ? people.filter((p) => {
          const name = p.name.toLowerCase();
          // A name already typed out in full needs no help.
          if (typing.query.trim() === name || (typing.query.endsWith(" ") && !name.startsWith(typing.query))) return false;
          return name.startsWith(typing.query) || name.split(/\s+/).some((word) => word.startsWith(typing.query));
        })
      : [];
  const active = Math.min(highlighted, offered.length - 1);

  const named = new Set(findMentions(text, people).flatMap((m) => m.ids));
  // Anyone already named in the words being changed has been told already.
  const alreadyTold = new Set(findMentions(initialValue, people).flatMap((m) => m.ids));
  const told = people.filter((p) => named.has(p.id) && !alreadyTold.has(p.id)).map((p) => p.name);

  function place(next: string, at: number) {
    setText(next);
    setCursor(at);
    // After React has written the new text into the box.
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at, at);
    });
  }

  function pick(person: Mentionable) {
    if (!typing) return;
    const inserted = `@${person.name} `;
    // Their list stays shut for this one: the name is in.
    setDismissed(typing.at);
    place(text.slice(0, typing.at) + inserted + text.slice(cursor).replace(/^ /, ""), typing.at + inserted.length);
  }

  // The button, for anyone who would rather tap than type the sign.
  function startMention() {
    const before = text.slice(0, cursor);
    const inserted = before === "" || /\s$/.test(before) ? "@" : " @";
    setDismissed(null);
    setHighlighted(0);
    place(before + inserted + text.slice(cursor), cursor + inserted.length);
  }

  function submit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action(formData);
        if (result) {
          setError(result.error);
          return;
        }
        setText(initialValue);
        setCursor(initialValue.length);
        setDismissed(null);
        onDone?.();
      } catch {
        setError("Something went wrong.");
      }
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
      className={card("flex flex-col gap-3 p-4 ring-1 ring-black/[0.04]")}>
      <label htmlFor={id} className="sr-only">
        {initialValue ? "Change your update" : "Add an update"}
      </label>
      <textarea
        ref={box}
        id={id}
        autoFocus={initialValue !== ""}
        name="body"
        rows={3}
        required
        maxLength={TASK_COMMENT_MAX}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setCursor(e.target.selectionStart);
          setHighlighted(0);
          // A new @ gets its list, even where an old one was closed.
          if (dismissed !== null && e.target.value[dismissed] !== "@") setDismissed(null);
        }}
        onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if (offered.length === 0 || !typing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setHighlighted((active + (e.key === "ArrowDown" ? 1 : offered.length - 1)) % offered.length);
          } else if (e.key === "Enter" || e.key === "Tab") {
            e.preventDefault();
            pick(offered[active]);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setDismissed(typing.at);
          }
        }}
        aria-controls={offered.length > 0 ? `${id}-mentions` : undefined}
        placeholder="Add an update. Type @ to get a colleague's attention"
        className={`${inputCompact} resize-y`}
      />
      {offered.length > 0 && (
        <ul id={`${id}-mentions`} role="listbox" aria-label="Team members" className="-mt-1 max-h-56 overflow-y-auto rounded-lg border border-black/10 py-1">
          {offered.map((person, i) => (
            <li key={person.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                // Keeps the cursor in the box.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(person)}
                className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm ${i === active ? "bg-teal-50" : "hover:bg-black/[0.03]"}`}
              >
                <Avatar name={person.name} size={24} />
                {person.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {people.length > 0 && (
            <button type="button" onClick={startMention} aria-label="Mention a colleague" className={`${button("secondary", "sm")} shrink-0`}>
              @
            </button>
          )}
          <p className={`min-w-0 text-xs ${error ? "text-red-600" : "text-zinc-500"}`} aria-live="polite">
            {error ?? (told.length > 0 ? `${new Intl.ListFormat("en-GB").format(told)} will be told they're needed.` : "")}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={pending} className={button("secondary", "sm")}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={pending} className={button("primary", "sm")}>
            {pending ? pendingLabel : submitLabel}
          </button>
        </div>
      </div>
    </form>
  );
}
