import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "페이플랜",
    short_name: "페이플랜",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f7fc",
    theme_color: "#5143c9",
    icons: [
      { src: "/payplan-192.png", sizes: "192x192", type: "image/png" },
      { src: "/payplan-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/payplan-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
