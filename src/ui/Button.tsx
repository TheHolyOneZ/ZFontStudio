import type { ButtonHTMLAttributes } from "react";
import "./ui.css";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: "primary" | "quiet";
}

export function Button({ tone = "quiet", className, type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={`zs-button zs-button-${tone}${className ? ` ${className}` : ""}`} {...rest} />;
}

export function Kbd({ children }: { children: string }) {
  return <kbd className="zs-kbd">{children}</kbd>;
}
