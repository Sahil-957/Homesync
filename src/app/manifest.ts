import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "HomeSync",
    short_name: "HomeSync",
    description: "Shared expenses, groceries, bills and household work in one place.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#f7f9fd",
    theme_color: "#ffffff",
    categories: ["finance", "lifestyle", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Add expense", url: "/expenses?open=expense" },
      { name: "Mark attendance", url: "/maid" },
      { name: "Note electricity meter", url: "/electricity?open=reading" },
      { name: "Add grocery purchase", url: "/purchases/new" },
    ],
  };
}
