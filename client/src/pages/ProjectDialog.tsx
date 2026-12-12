/** Create a project, or edit its name, type, description, parent and active state. */
import { useState } from "react";
import type { Project, ProjectSummary } from "@planning/shared";
import { api } from "../api/client";
import { Dialog, ErrorText, Field, useAction } from "../components/ui";
import { parentOptions, projectPath, subtreeIds } from "./projectTree";

interface Props {
  /** The project to edit; null creates one. */
  project: ProjectSummary | null;
  /** Parent suggested for a new project (null = top level). */
  defaultParentId?: string | null;
  /** All projects visible to the user, for the parent picker. */
  projects: ProjectSummary[];
  onClose(): void;
  onSaved(saved: Project): void;
}

export function ProjectDialog({
  project,
  defaultParentId = null,
  projects,
  onClose,
  onSaved,
}: Props) {
  const [name, setName] = useState(project?.name ?? "");
  const [projectType, setProjectType] = useState(project?.projectType ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [parentProjectId, setParentProjectId] = useState(
    project ? project.parentProjectId : defaultParentId,
  );
  const [active, setActive] = useState(project?.active ?? true);
  const { busy, error, run } = useAction();
  const valid = name.trim() !== "";

  // A project cannot move under itself or its own subprojects.
  const options = parentOptions(projects, project ? subtreeIds(projects, project.id) : undefined);
  const currentParent = project ? project.parentProjectId : defaultParentId;
  if (currentParent && !options.some((o) => o.id === currentParent)) {
    // Keep showing a parent the user cannot edit, so the dialog does not silently change it.
    options.unshift({
      id: currentParent,
      label: projectPath(projects, currentParent) || "(not accessible)",
    });
  }

  const save = () => {
    if (!valid || busy) return;
    const input = { name: name.trim(), projectType, description, parentProjectId };
    void run(async () => {
      onSaved(
        project
          ? await api.projects.update(project.id, { version: project.version, ...input, active })
          : await api.projects.create(input),
      );
    });
  };

  return (
    <Dialog
      title={project ? "Edit project" : "New project"}
      onClose={onClose}
      footer={
        <>
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" onClick={save} disabled={busy || !valid}>
            {project ? "Save" : "Create project"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Name">
          <input
            id="project-name"
            name="projectName"
            placeholder={project ? undefined : "New project name"}
            autoFocus={!project}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Project type">
          <input
            id="project-type"
            name="projectType"
            value={projectType}
            onChange={(e) => setProjectType(e.target.value)}
          />
        </Field>
        <Field label="Description">
          <textarea
            id="project-description"
            name="description"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <Field label="Parent project">
          <select
            id="project-parent"
            name="parentProjectId"
            aria-label="Parent project"
            value={parentProjectId ?? ""}
            onChange={(e) => setParentProjectId(e.target.value || null)}
          >
            <option value="">(none — top level)</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        {project && (
          <label className="pp-check">
            <input
              type="checkbox"
              id="project-active"
              name="active"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            Active
          </label>
        )}
        {/* Lets Enter in a field submit the form. */}
        <button type="submit" hidden />
      </form>
      <ErrorText error={error} />
    </Dialog>
  );
}
