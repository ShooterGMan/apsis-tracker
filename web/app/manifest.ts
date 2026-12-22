import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/", name: "Apsis Tracker", short_name: "Apsis",
    description: "Keep your vibe-coded projects from drifting away.",
    start_url: "/", display: "standalone",
    // Puts Apsis in the phone's share sheet: shared links and text become ideas for a project.
    share_target: {
      action: "/api/share", method: "POST", enctype: "multipart/form-data",
      params: { title: "title", text: "text", url: "url", files: [{ name: "image", accept: ["image/*"] }] },
    }, background_color: "#0c1420", theme_color: "#0c1420",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
