import { redirect } from "next/navigation";

/** The site opens on the sign-in page, which sends whoever is signed in to the dashboard. */
export default function Home() {
  redirect("/login");
}
