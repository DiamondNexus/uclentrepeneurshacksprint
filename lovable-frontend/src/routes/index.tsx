import { createFileRoute } from "@tanstack/react-router";
import { Wayfinder } from "@/components/wayfinder/Wayfinder";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Wayfinder — plan journeys in plain words" },
      { name: "description", content: "Describe your journey and compare scored, explained routes across London." },
      { property: "og:title", content: "Wayfinder — plan journeys in plain words" },
      { property: "og:description", content: "Describe your journey and compare scored, explained routes across London." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Wayfinder,
});
