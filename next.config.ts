import type { NextConfig } from "next";
import { resumeListed } from "./lib/site";

const nextConfig: NextConfig = {
  async redirects() {
    // The model-kit design was first tried out at /kit. It is the home page now.
    return [{ source: "/kit", destination: "/", permanent: false }];
  },
  async headers() {
    // While the résumé file is not meant for search results, it says so itself (see `resumeListed`).
    return resumeListed ? [] : [{ source: "/resume.pdf", headers: [{ key: "X-Robots-Tag", value: "noindex" }] }];
  },
};

export default nextConfig;
