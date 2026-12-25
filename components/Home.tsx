"use client";

import { SignInButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading, Unauthenticated, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { Dashboard } from "./Dashboard";
import { categories, sentence } from "./ToolForm";
import { ToolIcon } from "./ToolIcon";
import { primary } from "./ui";

export function Home() {
  return (
    <>
      <AuthLoading>
        <p role="status" className="mx-auto max-w-6xl px-4 py-10 text-muted sm:px-6">Loading…</p>
      </AuthLoading>
      <Authenticated><Dashboard /></Authenticated>
      <Unauthenticated><PublicPage /></Unauthenticated>
    </>
  );
}

function PublicPage() {
  return <PublicBoard tools={useQuery(api.tools.listPublic)} />;
}

export function PublicBoard({ tools }: { tools: FunctionReturnType<typeof api.tools.listPublic> | undefined }) {
  return (
    <>
      <section className="mx-auto grid max-w-6xl justify-items-start gap-8 px-4 py-12 sm:px-6 sm:py-16">
        <h1 className="signage text-4xl leading-[1.05] sm:text-5xl lg:text-6xl">
          <span className="block">Borrow what you need.</span>{" "}
          <span className="block">Lend what you don&rsquo;t.</span>
        </h1>
        <SignInButton mode="modal">
          <button className={`${primary} min-h-12 px-6 text-base`}>Sign in to lend or borrow</button>
        </SignInButton>
      </section>
      <section aria-labelledby="available" className="pegboard text-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 sm:py-12">
          <h2 id="available" className="text-xl font-bold"><span className="bg-board pr-2">Available now</span></h2>
          {!tools && <p role="status"><span className="bg-board pr-2">Loading…</span></p>}
          {tools?.length === 0 && (
            <div className="grid gap-6">
              <div className="flex flex-wrap gap-x-14 gap-y-6">
                {categories.map((category) => <ToolIcon key={category} category={category} away />)}
              </div>
              <p><span className="bg-board pr-2">The board is empty. Sign in to hang up the first tool.</span></p>
            </div>
          )}
          {tools && tools.length > 0 && (
            <ul className="grid grid-cols-2 gap-x-5 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
              {tools.map((tool, index) => (
                <li key={index} className="grid content-start justify-items-center gap-3">
                  <ToolIcon category={tool.category} />
                  <div className="w-full rounded bg-surface px-3 py-2 text-center text-ink">
                    <p className="font-bold break-words">{tool.name}</p>
                    <p className="text-sm text-muted">{sentence(tool.category)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
