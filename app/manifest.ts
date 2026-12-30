import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Glenn Drills",
    short_name: "Glenn Drills",
    description:
      "Glenn Esports daily drill uploads, EXIF verification, roster profiles, and monthly team overview.",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f6f8",
    theme_color: "#f5f6f8",
    icons: [
      {
        src: "/glenn-logo.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
