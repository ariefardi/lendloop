import { ClerkProvider, Show, SignInButton, SignUpButton, UserButton } from "@clerk/nextjs";
import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";
import ConvexClientProvider from "@/components/ConvexClientProvider";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: "LendLoop",
  description: "Borrow what you need. Lend what you don’t.",
};

const clerkAppearance = {
  variables: { colorPrimary: "#14202b", borderRadius: "0.375rem", fontFamily: "var(--font-archivo)" },
};

const clerkText = {
  signIn: { start: { title: "Sign in to LendLoop", titleCombined: "Continue to LendLoop" } },
  signUp: { start: { title: "Join LendLoop", titleCombined: "Join LendLoop" } },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <ClerkProvider appearance={clerkAppearance} localization={clerkText}>
          <header className="border-b border-line bg-surface">
            <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
              <Link href="/" className="signage text-xl">LendLoop</Link>
              <div className="flex items-center gap-1 text-sm font-semibold [&>button]:min-h-11 [&>button]:px-3 [&>button]:hover:underline">
                <Suspense>
                  <Show when="signed-out">
                    <SignInButton mode="modal" />
                    <SignUpButton mode="modal" />
                  </Show>
                  <Show when="signed-in">
                    <UserButton />
                  </Show>
                </Suspense>
              </div>
            </div>
          </header>
          <ConvexClientProvider>{children}</ConvexClientProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
