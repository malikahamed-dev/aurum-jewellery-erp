import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[0.6rem] font-medium transition-all duration-150 disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass [&_svg]:shrink-0 select-none",
  {
    variants: {
      variant: {
        primary:
          "bg-oxblood text-[#fdf6ec] shadow-[0_1px_0_rgba(255,255,255,0.14)_inset,0_8px_18px_-10px_rgba(108,31,44,0.6)] hover:bg-oxblood-deep active:translate-y-px",
        brass:
          "bg-gradient-to-b from-[#c59b58] to-[#ab8244] text-[#231410] border border-[#8a6832]/50 shadow-[0_1px_0_rgba(255,255,255,0.35)_inset,0_8px_18px_-10px_rgba(138,104,50,0.55)] hover:brightness-[1.04] active:translate-y-px",
        outline: "border border-line-strong bg-surface text-ink hover:border-brass hover:bg-brass-soft/50",
        ghost: "text-ink-soft hover:bg-surface-3/70 hover:text-ink",
        subtle: "bg-surface-2 text-ink border border-line hover:bg-surface-3",
        danger: "bg-crimson text-white hover:bg-[#86202a]",
        "danger-outline": "border border-crimson-line bg-crimson-soft/60 text-crimson hover:bg-crimson-soft",
        link: "text-oxblood underline-offset-4 hover:underline px-0 h-auto",
        dark: "bg-espresso text-[#f7efdf] hover:bg-espresso-deep border border-white/5",
      },
      size: {
        sm: "h-8 px-3 text-[0.78rem] [&_svg]:size-3.5",
        md: "h-9 px-4 text-[0.83rem] [&_svg]:size-4",
        lg: "h-11 px-5 text-[0.9rem] [&_svg]:size-4",
        icon: "h-9 w-9 [&_svg]:size-4",
        "icon-sm": "h-8 w-8 [&_svg]:size-3.5",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  pending?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant, size, asChild = false, pending = false, children, disabled, ...props },
  ref,
) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      ref={ref}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || pending}
      {...props}
    >
      {pending ? (
        <>
          <Loader2 className="animate-spin" aria-hidden />
          {children}
        </>
      ) : (
        children
      )}
    </Comp>
  );
});
