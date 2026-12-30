import PortalClient from "@/components/PortalClient";
import { loadPublicDashboard } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function PortalPage() {
  const data = await loadPublicDashboard();
  return (
    <PortalClient
      configured={data.configured}
      setupError={data.setupError}
    />
  );
}
