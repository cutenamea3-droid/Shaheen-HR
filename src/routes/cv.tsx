import { createFileRoute } from "@tanstack/react-router";
import { PROFILE } from "@/cv/content";
import { CvPortfolio } from "@/cv/CvPortfolio";

export const Route = createFileRoute("/cv")({
  head: () => ({
    meta: [
      { title: `${PROFILE.fullName} — ${PROFILE.role}` },
      {
        name: "description",
        content:
          `${PROFILE.role} at ${PROFILE.company}. Experience in recruitment, payroll reporting, driver safety, fleet compliance, and dispatch.`,
      },
      { property: "og:title", content: "Muhammad Yousaf Shahzad — CV" },
      {
        property: "og:description",
        content: "Human resources, fleet compliance, driver safety, dispatch, and sales.",
      },
      { property: "og:type", content: "profile" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CvPage,
});

function CvPage() {
  return <CvPortfolio dashboardHref="/" />;
}
