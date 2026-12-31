"use client"

import { useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner } from "sonner"

import { usePortalLightSurface } from "@/lib/portal-light-surface"

type ToasterProps = React.ComponentProps<typeof Sonner>

/**
 * Whether the document is painted dark RIGHT NOW.
 *
 * `useTheme()` alone cannot answer this: portal pages strip the `.dark` class
 * from `<html>` so they stay light-branded, while next-themes keeps reporting
 * the advisor's dashboard preference (`"dark"`). Sonner does not read the class
 * — it reads a `theme` PROP and stamps its own `data-theme` on the list — so
 * those dark toasts floated over an otherwise light portal.
 *
 * Reading the class the page is actually rendered with keeps the toasts in step
 * with the surface underneath them: every portal page is light, so its
 * confirmations are light.
 */
function useDocumentDarkClass(): boolean {
  const [dark, setDark] = useState(false)

  useEffect(() => {
    const root = document.documentElement
    const sync = () => setDark(root.classList.contains("dark"))
    sync()
    // The portal layout removes the class while a portal page is mounted, and
    // next-themes re-applies it on mount — follow both.
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ["class"] })
    return () => observer.disconnect()
  }, [])

  return dark
}

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()
  /**
   * A portal page is light whatever the dashboard preference is, and a portal
   * surface held inside another tree says the same thing explicitly.
   */
  const portalLightSurface = usePortalLightSurface()
  const documentIsDark = useDocumentDarkClass()

  const surfaceTheme: ToasterProps["theme"] =
    !portalLightSurface && documentIsDark
      ? (theme as ToasterProps["theme"])
      : "light"

  return (
    <Sonner
      theme={surfaceTheme}
      position="top-right"
      className="toaster group"
      // Clears the fixed app header plus ~20px of breathing room so the
      // Saving/autosave toasts don't crowd the header action cluster.
      style={{ top: "5.75rem" }}
      /**
       * Every toast carries its own close button: a "Saving…" that never resolves
       * or a long Undo confirmation has to be dismissible without waiting it out
       * or finding the right swipe direction.
       */
      closeButton
      /**
       * Keep the stack EXPANDED. Sonner's default collapsed stack tucks each older
       * toast BEHIND the front one — scaled down, its content hidden, lower z — so
       * a second toast reads as layered under the first. Expanded lays them out in
       * a column with a gap, so no toast ever covers another.
       */
      expand
      // A short burst (an upload plus its confirmation) stays readable; anything
      // beyond this waits its turn instead of piling onto the list.
      visibleToasts={4}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          // The close button is Sonner's own 20px circle; `!` because Sonner's
          // injected stylesheet outranks plain utilities. Kept fully opaque and
          // themed so it is visible on a plain toast AND a rich-coloured one.
          closeButton:
            "group-[.toast]:!h-5 group-[.toast]:!w-5 group-[.toast]:!border-border group-[.toast]:!bg-background group-[.toast]:!text-foreground/80 group-[.toast]:!opacity-100 group-[.toast]:hover:!bg-muted group-[.toast]:hover:!text-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
