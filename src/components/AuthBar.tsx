"use client";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";

// Rendered only when Clerk is configured (see Shell).
export function AuthBar() {
  return (
    <>
      <Show when="signed-out"><SignInButton mode="modal" /></Show>
      <Show when="signed-in"><UserButton /></Show>
    </>
  );
}
