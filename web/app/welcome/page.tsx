import type { Metadata } from "next";
import { Shell } from "@/components/shell";
import { WelcomeForm } from "@/components/welcome-form";
import { requireUser } from "@/lib/firebase";
import { prefsOf } from "@/lib/nudges";
import { getProfile } from "@/lib/store";

export const metadata: Metadata = { title: "Welcome" };

/** Asked once, after the first sign-in. Settings has the same choices later. */
export default async function Welcome() {
  const { uid } = await requireUser("/welcome");
  const profile = await getProfile(uid);
  return (
    <Shell>
      <div className="pt-4"><WelcomeForm prefs={prefsOf(profile)} vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} /></div>
    </Shell>
  );
}
