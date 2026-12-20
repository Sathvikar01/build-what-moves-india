"use client";
import Image, { type ImageProps } from "next/image";
import { useEffect, useState } from "react";
import { useAuth } from "./auth";
import { isBrowserUser } from "../client/browser-session";
import { getPhoto } from "../client/browser-data";

export function Photo({ asset, alt, ...props }: Omit<ImageProps, "src"> & { asset: string }) {
  const local = isBrowserUser(useAuth());
  const [url, setUrl] = useState<{ id: string; src: string }>();
  useEffect(() => {
    if (!local) return;
    let active = true,
      src = "";
    void getPhoto(asset)
      .then((blob) => {
        if (active && blob) {
          src = URL.createObjectURL(blob);
          setUrl({ id: asset, src });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [asset, local]);
  if (local && url?.id !== asset) return <span>{alt}</span>;
  return (
    <Image
      {...props}
      unoptimized
      alt={alt}
      src={local ? url!.src : "/api/uploads/" + encodeURIComponent(asset)}
    />
  );
}
