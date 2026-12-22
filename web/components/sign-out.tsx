"use client";
import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { endSession } from "@/app/actions";
import { clientAuth, type ClientConfig } from "@/lib/firebase-client";

/** Signs out of Apsis and of Google in this browser, so the sign-in page can offer a different account. */
export function SignOut({ config, label = "Sign out", next, primary = false }: { config: ClientConfig; label?: string; next?: string; primary?: boolean }) {
  const router = useRouter();
  const target = next ? `/login?${new URLSearchParams({ next })}` : "/login";
  return (
    <button className={primary ? "btn btn-primary w-full" : "btn"} onClick={async () => { await signOut(clientAuth(config)); await endSession(); router.replace(target); }}>{label}</button>
  );
}
