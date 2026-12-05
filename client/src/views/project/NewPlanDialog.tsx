/** Create a plan in the current project (top bar: Plans → + New plan…). */
import { useState } from "react";
import type { Plan } from "@planning/shared";
import { api } from "../../api/client";
import { Dialog, ErrorText, Field, useAction } from "../../components/ui";

export function NewPlanDialog({
  projectId,
  onClose,
  onCreated,
}: {
  projectId: string;
  onClose(): void;
  onCreated(plan: Plan): void;
}) {
  const [name, setName] = useState("");
  const [planType, setPlanType] = useState("internal");
  const [description, setDescription] = useState("");
  const { busy, error, run } = useAction();
  const valid = name.trim() !== "" && planType.trim() !== "";

  const create = () => {
    if (!valid || busy) return;
    void run(async () => {
      const plan = await api.plans.create(projectId, {
        name: name.trim(),
        planType: planType.trim(),
        description,
        ownerPartyId: null,
      });
      onCreated(plan);
    });
  };

  return (
    <Dialog
      title="New plan"
      onClose={onClose}
      footer={
        <>
          <span className="pp-spacer" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="pp-primary" onClick={create} disabled={busy || !valid}>
            Create
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <Field label="Name">
          <input
            name="newPlanName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Delivery"
            autoFocus
          />
        </Field>
        <Field label="Plan type">
          <input
            name="newPlanType"
            value={planType}
            onChange={(e) => setPlanType(e.target.value)}
            placeholder="contract, internal, …"
          />
        </Field>
        <Field label="Description">
          <textarea
            name="newPlanDescription"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        {/* Lets Enter in a field submit the form. */}
        <button type="submit" hidden />
      </form>
      <ErrorText error={error} />
    </Dialog>
  );
}
