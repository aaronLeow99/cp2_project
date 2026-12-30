import { ReadinessPage } from "../features/status/components/ReadinessPage";

export function StatusRoute() {
  return <ReadinessPage baseUrl={window.location.origin} />;
}
