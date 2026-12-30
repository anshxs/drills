import HomeDashboardClient from "@/components/HomeDashboardClient";
import { loadPublicDashboard } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const data = await loadPublicDashboard();
  return <HomeDashboardClient initialData={data} />;
}
