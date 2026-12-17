import type { MetadataRoute } from "next";

const siteUrl = "https://batchlogg.com";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/members/*/recipes/*", "/public-recipes/*", "/community/forum"],
      disallow: [
        "/admin/",
        "/api/",
        "/auth/",
        "/batch-history/",
        "/community/",
        "/dashboard/",
        "/inventory/",
        "/kar/",
        "/members",
        "/my-recipes",
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
