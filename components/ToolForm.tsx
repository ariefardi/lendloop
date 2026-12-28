"use client";

import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { button, ErrorText, field, label, primary, useSubmit } from "./ui";

export type Tool = FunctionReturnType<typeof api.tools.list>["page"][number];
export const categories = ["power tools", "garden", "kitchen", "camping", "other"] as const;
export const sentence = (text: string) => text[0].toUpperCase() + text.slice(1);
const conditions = ["like new", "good", "worn"] as const;

export function ToolForm({ tool, onDone }: { tool?: Tool; onDone: () => void }) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const { pending, error, submit } = useSubmit();

  async function save(form: FormData) {
    const values = {
      name: String(form.get("name")),
      category: String(form.get("category")) as Tool["category"],
      condition: String(form.get("condition")) as Tool["condition"],
      description: String(form.get("description")),
    };
    if (await submit(() => (tool ? update({ toolId: tool._id, ...values }) : create(values)))) onDone();
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save(new FormData(event.currentTarget));
      }}
    >
      <label className={label}>
        Name
        <input name="name" required maxLength={80} defaultValue={tool?.name} className={field} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}>
          Category
          <select name="category" defaultValue={tool?.category} className={field}>
            {categories.map((value) => <option key={value} value={value}>{sentence(value)}</option>)}
          </select>
        </label>
        <label className={label}>
          Condition
          <select name="condition" defaultValue={tool?.condition ?? "good"} className={field}>
            {conditions.map((value) => <option key={value} value={value}>{sentence(value)}</option>)}
          </select>
        </label>
      </div>
      <label className={label}>
        Short description
        <textarea name="description" rows={2} maxLength={500} defaultValue={tool?.description} className={field} />
      </label>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <button className={primary} disabled={pending}>{tool ? "Save changes" : "List tool"}</button>
        <button type="button" className={button} onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}
