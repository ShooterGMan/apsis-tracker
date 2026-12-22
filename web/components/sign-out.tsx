"use client";
import { signOut } from "firebase/auth";
import { useRouter } from "next/navigation";
import { endSession } from "@/app/actions";
import { clientAuth, type ClientConfig } from "@/lib/firebase-client";

export function SignOut({ config }: { config: ClientConfig }) {
  const router = useRouter();
  return (
    <button className="btn" onClick={async () => { await signOut(clientAuth(config)); await endSession(); router.replace("/login"); }}>Sign out</button>
  );
}
