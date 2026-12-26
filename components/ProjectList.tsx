"use client";

import { useRef } from "react";
import { shops } from "@/lib/street";

/** "All projects" button and the list it opens, for people who want to skip the ride. */
export default function ProjectList() {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  return (
    <>
      <button type="button" className="chip" onClick={() => dialog.current?.showModal()}>
        All projects
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="all-projects"
        className="sheet"
        onClick={(e) => e.target === e.currentTarget && close()}
      >
        <div className="sheet-in">
          <div className="flex items-center justify-between gap-4 pb-4">
            <h2 id="all-projects" className="heading">
              All {shops.length} projects
            </h2>
            <button type="button" className="btn btn-dark" onClick={close}>
              Close
            </button>
          </div>
          <ol>
            {shops.map((s) => (
              <li key={s.key}>
                <a href={`#${s.id}`} onClick={close}>
                  <i style={{ background: s.color }} />
                  <strong>{s.project.client}</strong>
                  <span>{s.contents}</span>
                </a>
              </li>
            ))}
          </ol>
        </div>
      </dialog>
    </>
  );
}
