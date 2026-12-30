import { redirect } from "next/navigation";
import AdminClient from "@/components/AdminClient";
import { getAdminSession } from "@/lib/auth";
import { loadPublicDashboard } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  // Hidden admin panel: never render an admin login form publicly.
  // Unlock only by entering ADMIN_PIN on the /portal PIN screen.
  const session = await getAdminSession();
  if (!session) {
    redirect("/");
  }

  const data = await loadPublicDashboard();
  return (
    <AdminClient configured={data.configured} setupError={data.setupError} />
  );
}
