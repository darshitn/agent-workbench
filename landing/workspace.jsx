import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Toaster, toast } from "sonner";

const initial = [
  {
    id: "atlas",
    name: "Atlas",
    account: "Codex 1",
    command: "npm test -- --watch",
    result: "18 tests passed",
    note: "Watching for changes…",
    quota: 72,
  },
  {
    id: "signal",
    name: "Signal",
    account: "Codex 2",
    command: "npm run dev",
    result: "Development server ready",
    note: "Listening on localhost:5173",
    quota: 38,
  },
];
const dev = __QA__ ? new URLSearchParams(location.search).get("fixture") : null;
const fixtures = __QA__
  ? {
      long: [
        {
          ...initial[0],
          name: "Internationalization-and-accessibility-regression-suite",
        },
        { ...initial[1], name: "開発環境" },
      ],
      empty: [],
      one: initial.slice(0, 1),
      many: Array.from({ length: 100 }, (_, i) => ({
        ...initial[i % 2],
        id: "sample-" + i,
        name: "Workspace " + (i + 1),
      })),
    }
  : {};

function ProjectEditor({ editing, projects, save, close, remove }) {
  const dialog = useRef(null);
  const [name, setName] = useState(editing?.name || "");
  const [error, setError] = useState("");
  React.useEffect(() => {
    dialog.current.showModal();
  }, []);
  function submit(e) {
    e.preventDefault();
    const value = name.trim();
    if (
      !value ||
      projects.some(
        (p) =>
          p.id !== editing?.id && p.name.toLowerCase() === value.toLowerCase(),
      )
    ) {
      setError(
        value ? "Choose a different project name." : "Enter a project name.",
      );
      dialog.current.querySelector("input").focus();
      return;
    }
    save(value);
  }
  return (
    <dialog ref={dialog} onCancel={close} aria-labelledby="edit-title">
      <form onSubmit={submit} noValidate>
        <h3 id="edit-title">
          {editing ? "Edit sample project" : "Add a sample project"}
        </h3>
        <label htmlFor="project-name">Project name</label>
        <input
          id="project-name"
          autoFocus
          value={name}
          maxLength={80}
          onChange={(e) => {
            setName(e.target.value);
            setError("");
          }}
          aria-invalid={!!error}
          aria-describedby="name-error"
        />
        <p id="name-error" role="status">
          {error}
        </p>
        <div className="dialog-actions">
          {editing && (
            <button type="button" onClick={remove}>
              Remove sample
            </button>
          )}
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="save" type="submit">
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}

function Workspace() {
  const [projects, setProjects] = useState(() => fixtures[dev] || initial);
  const [active, setActive] = useState(projects[0]?.id);
  const [editor, setEditor] = useState(null);
  const [view, setView] = useState("Terminal");
  const sequence = useRef(0);
  const surface = useRef(null),
    drag = useRef(null),
    trigger = useRef(null);
  const current = projects.find((p) => p.id === active);
  const index = projects.indexOf(current);
  function choose(id) {
    setActive(id);
  }
  function openEditor(mode, e) {
    trigger.current = e.currentTarget;
    setEditor(mode);
  }
  function close() {
    setEditor(null);
    requestAnimationFrame(() => {
      (trigger.current?.isConnected
        ? trigger.current
        : document.querySelector(".add")
      ).focus();
    });
  }
  function save(name) {
    if (editor === "edit") {
      setProjects(projects.map((p) => (p.id === active ? { ...p, name } : p)));
      toast.success("Sample project renamed");
    } else {
      const project = {
        id: "added-" + ++sequence.current,
        name,
        account: "Custom CLI",
        command: "pwd",
        result: "Directory ready",
        note: "Waiting for input…",
        quota: null,
      };
      setProjects([...projects, project]);
      choose(project.id);
      toast.success("Sample project added");
    }
    close();
  }
  function remove() {
    const next = projects.filter((p) => p.id !== active);
    setProjects(next);
    choose(next[Math.min(index, next.length - 1)]?.id);
    close();
    toast("Sample project removed");
  }
  function finishDrag(e, cancel = false) {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    const dx = e.clientX - drag.current.x;
    const dy = e.clientY - drag.current.y;
    drag.current = null;
    surface.current.classList.remove("tracking");
    surface.current.style.transform = "";
    if (
      !cancel &&
      Math.abs(dx) > 55 &&
      Math.abs(dx) > Math.abs(dy) * 1.4 &&
      projects.length > 1
    )
      choose(
        projects[
          (index + (dx < 0 ? 1 : -1) + projects.length) % projects.length
        ].id,
      );
  }
  return (
    <>
      <div className="console">
        <div className="console-head flex items-center justify-between">
          <span>
            <i className="window-dots" aria-hidden="true" /> Agent Workbench
          </span>
          <span className="console-badge">Interactive sample</span>
        </div>
        <div className="console-grid">
          <aside className="project-rail">
            <div className="rail-head">
              <span>Projects</span>
              <button
                className="add"
                onClick={(e) => openEditor("add", e)}
                aria-label="Add sample project"
              >
                +
              </button>
            </div>
            <div className="project-list">
              {projects.map((p) => (
                <button
                  key={p.id}
                  className="project"
                  onClick={() => choose(p.id)}
                  aria-pressed={active === p.id}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24">
                    <path d="M3 6h7l2 2h9v12H3z" />
                  </svg>
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          </aside>
          <section
            className="terminal-panel"
            aria-label="Sample project details"
          >
            {current ? (
              <>
                <div className="terminal-tools">
                  <div className="views">
                    {["Terminal", "Usage"].map((v) => (
                      <button
                        aria-pressed={view === v}
                        onClick={() => setView(v)}
                        key={v}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <button
                    className="edit"
                    onClick={(e) => openEditor("edit", e)}
                  >
                    Edit project
                  </button>
                </div>
                <div
                  className="screen"
                  onPointerDown={(e) => {
                    if (e.pointerType === "mouse" || !e.isPrimary) return;
                    surface.current.classList.add("tracking");
                    drag.current = {
                      id: e.pointerId,
                      x: e.clientX,
                      y: e.clientY,
                    };
                    e.currentTarget.setPointerCapture(e.pointerId);
                  }}
                  onPointerMove={(e) => {
                    if (
                      drag.current?.id === e.pointerId &&
                      !matchMedia("(prefers-reduced-motion: reduce)").matches
                    )
                      surface.current.style.transform =
                        "translateX(" + (e.clientX - drag.current.x) + "px)";
                  }}
                  onPointerCancel={(e) => finishDrag(e, true)}
                  onPointerUp={(e) => finishDrag(e)}
                >
                  <div ref={surface} className="screen-inner">
                    <div className="terminal-id">
                      <i /> {current.account} <span>/ {current.name}</span>
                    </div>
                    {view === "Terminal" ? (
                      <>
                        <p className="path">
                          ~/projects/
                          {current.name.toLowerCase().replace(/\s+/g, "-")}
                        </p>
                        <p className="command">
                          <b>❯</b> {current.command}
                        </p>
                        <p className="result">✓ {current.result}</p>
                        <p className="note">{current.note}</p>
                        <span className="caret" />
                      </>
                    ) : (
                      <div className="account-report">
                        <strong>
                          {current.quota == null
                            ? "No report linked"
                            : current.quota + "% remaining"}
                        </strong>
                        <p>
                          {current.quota == null
                            ? "Quota unavailable for this sample CLI."
                            : "Sample provider quota · 5-hour window"}
                        </p>
                        {current.quota != null && (
                          <meter
                            value={current.quota}
                            min="0"
                            max="100"
                            aria-label="Quota remaining"
                          />
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="empty">
                <h3>No sample projects</h3>
                <p>Use the plus button to open your first workspace.</p>
              </div>
            )}
          </section>
        </div>
        <div className="console-foot">
          <span role="status">
            {current
              ? current.name + " · " + current.account
              : "No project selected"}
          </span>
          <span>
            {projects.length}{" "}
            {projects.length === 1 ? "workspace" : "workspaces"}
          </span>
        </div>
      </div>
      {editor && (
        <ProjectEditor
          editing={editor === "edit" ? current : null}
          projects={projects}
          save={save}
          close={close}
          remove={remove}
        />
      )}
      <Toaster
        position="bottom-center"
        theme="dark"
        duration={2200}
        visibleToasts={1}
      />
    </>
  );
}
createRoot(document.querySelector("#lab-root")).render(<Workspace />);
