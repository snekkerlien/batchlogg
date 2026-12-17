"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  ACQUISITION_SOURCE_STORAGE_KEY,
  inferAcquisitionSource,
} from "@/lib/analytics/acquisitionSource";

export default function AcquisitionSourceTracker() {
  const pathname = usePathname();

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(ACQUISITION_SOURCE_STORAGE_KEY)) return;
      const source = inferAcquisitionSource(
        document.referrer,
        window.location.search,
        window.location.hostname,
        pathname
      );
      if (source !== "direct") {
        window.sessionStorage.setItem(ACQUISITION_SOURCE_STORAGE_KEY, source);
      }
    } catch (error) {
      console.error("Could not preserve signup source category for this session", error);
    }
  }, [pathname]);

  return null;
}
