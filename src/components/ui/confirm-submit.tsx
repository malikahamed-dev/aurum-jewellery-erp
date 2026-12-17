"use client";

import * as React from "react";
import { Button, type ButtonProps } from "./button";

/** Submit button that asks for confirmation before submitting its form. */
export function ConfirmSubmit({
  message,
  children,
  onClick,
  ...props
}: ButtonProps & { message: string }) {
  return (
    <Button
      type="submit"
      {...props}
      onClick={(e) => {
        if (!window.confirm(message)) {
          e.preventDefault();
          return;
        }
        onClick?.(e);
      }}
    >
      {children}
    </Button>
  );
}
