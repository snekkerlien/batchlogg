import type { HTMLAttributes } from "react";

type PageLoadingProps = HTMLAttributes<HTMLElement> & {
  as?: "div" | "main" | "p";
  active?: boolean;
};

export default function PageLoading({ as: Element = "div", active = true, ...props }: PageLoadingProps) {
  return <Element {...props} data-page-loading={active ? "" : undefined} />;
}
