import type { ReactNode } from "react";

export default function Alert({ kind = "error", children }: { kind?: "error" | "success" | "info"; children?: ReactNode }) {
  if (!children) return null;
  return <div className={`alert ${kind}`} role={kind === "error" ? "alert" : "status"}>{children}</div>;
}
