import SimulatorAnalytics from "./SimulatorAnalytics";

export const metadata = {
  title: "Simulator V2 Analytics | SeaRealm TCG",
  description: "Explore simulator card usage and AI difficulty, then see anonymous Ranked outcomes, deck matchups, and the effect of going first in SeaRealm.",
  alternates: { canonical: "/simulator-v2/analytics" },
};

export default function SimulatorAnalyticsPage() {
  return <SimulatorAnalytics />;
}
