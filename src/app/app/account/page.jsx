import { redirect } from "next/navigation";
import AdventureAuthGate from "@/app/adventure/AdventureAuthGate";
import { getAuthorizedPlayerAccount } from "@/lib/playerAccountServer";

export const dynamic = "force-dynamic";
export const metadata = { title: "Player account | SeaRealm", robots: { index: false, follow: false } };

export default async function PlayerAccountPage({ searchParams }) {
  const params = await searchParams;
  try {
    await getAuthorizedPlayerAccount();
  } catch (error) {
    if (error.status === 503) return <main className="mx-auto max-w-lg px-6 py-16">
      <h1 className="text-3xl font-bold">Player account</h1>
      <p className="my-5" role="status">{error.message}</p>
      <a className="underline" href="/app/account">Try again</a>
      <a className="ml-6 underline" href="/app/index.html#profile">Back to profile</a>
    </main>;
    const message = params?.auth_error
      ? "Sign-in did not finish. Try again or request a fresh email link."
      : null;
    return <AdventureAuthGate playerAccount initialError={message} signedInEmail={error.email} />;
  }
  redirect("/app/index.html#profile");
}
