import { redirect } from "next/navigation";

/**
 * Compatibility alias redirecting /auth/sign-in to /masuk.
 */
export default function AuthSignInAliasPage() {
  redirect("/masuk");
}
