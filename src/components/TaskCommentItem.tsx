"use client";

import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { RichText } from "@/components/RichText";
import { TaskCommentForm } from "@/components/TaskCommentForm";
import type { ActionResult } from "@/lib/actionResult";
import type { Mentionable } from "@/lib/richText";
import type { PersonTone } from "@/lib/personTone";

// One update in a task's thread: a bubble as wide as its words, in the colour of
// whoever wrote it. The author can change it afterwards.
export function TaskCommentItem({
  id,
  author,
  tone,
  when,
  edited,
  body,
  people,
  edit,
}: {
  id: string;
  author: string;
  tone: PersonTone;
  when: string;
  edited: boolean;
  body: string;
  // Who can be named in it.
  people: Mentionable[];
  // Only given to the person who wrote it.
  edit?: (formData: FormData) => Promise<ActionResult>;
}) {
  const [editing, setEditing] = useState(false);

  return (
    <li className="flex gap-3">
      <Avatar name={author} size={32} tone={tone.avatar} />
      {editing && edit ? (
        <div className="min-w-0 flex-1">
          <TaskCommentForm
            id={`edit-${id}`}
            action={edit}
            people={people.filter((p) => p.name !== author)}
            initialValue={body}
            submitLabel="Save"
            pendingLabel="Saving…"
            onDone={() => setEditing(false)}
            onCancel={() => setEditing(false)}
          />
        </div>
      ) : (
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <div className={`max-w-full rounded-2xl rounded-tl-md px-4 py-3 ring-1 sm:max-w-[85%] ${tone.bubble}`}>
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-medium">{author}</span>
              <span className="text-xs text-zinc-500">
                {when}
                {edited && " · edited"}
              </span>
            </p>
            <p className="mt-1 text-[15px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">
              <RichText text={body} people={people} />
            </p>
          </div>
          {edit && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="px-1 text-xs text-zinc-500 underline decoration-dotted underline-offset-2 hover:text-zinc-900"
            >
              Edit
            </button>
          )}
        </div>
      )}
    </li>
  );
}
