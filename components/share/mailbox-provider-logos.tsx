/**
 * Mailbox provider marks for the Share dialog.
 *
 * Inline SVG rather than image files: the dialog renders in modals, print views
 * and dark mode, and two ~1 KB paths beat four network requests (and cannot 404
 * behind /api/r2). Shapes are simplified brand marks, not the trademarked
 * artwork, and both are decorative — the button's label always names the
 * provider, so `aria-hidden` is correct.
 */

export function GmailLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {/* white envelope body */}
      <path
        fill="#ffffff"
        d="M2 6.6h20v11.2a1.6 1.6 0 0 1-1.6 1.6H3.6A1.6 1.6 0 0 1 2 17.8Z"
      />
      {/* green left edge, blue right edge */}
      <path fill="#34a853" d="M5.4 6.6H2v11.2a1.6 1.6 0 0 0 1.6 1.6h1.8Z" />
      <path fill="#4285f4" d="M18.6 6.6H22v11.2a1.6 1.6 0 0 1-1.6 1.6h-1.8Z" />
      {/* red envelope flaps */}
      <path
        fill="#ea4335"
        d="M2 6.6 5.4 9.2v8.2H3.6A1.6 1.6 0 0 1 2 15.8Zm20 0-3.4 2.6v8.2h1.8a1.6 1.6 0 0 0 1.6-1.6Z"
      />
      {/* the M */}
      <path fill="#ea4335" d="M5.4 6.6 12 11.6l6.6-5v2.5L12 14.1 5.4 9.1Z" />
      {/* yellow corner folds */}
      <path fill="#fbbc04" d="M2 6.6 5.4 9.2V7.2L4.1 6.1a.9.9 0 0 0-1.4.7Z" />
      <path fill="#fbbc04" d="M22 6.6 18.6 9.2V7.2l1.3-1.1a.9.9 0 0 1 1.4.7Z" />
    </svg>
  );
}

export function OutlookLogo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {/* the lighter envelope panel behind the tile */}
      <path fill="#28a8ea" d="M16 7h5.2A1.8 1.8 0 0 1 23 8.8v6.4a1.8 1.8 0 0 1-1.8 1.8H16Z" />
      {/* the blue tile */}
      <path fill="#0f6cbd" d="M1 4.6h13.2A1.8 1.8 0 0 1 16 6.4v11.2a1.8 1.8 0 0 1-1.8 1.8H1Z" />
      {/* the O */}
      <path
        fill="#ffffff"
        d="M8.6 7.4c2.2 0 3.6 1.8 3.6 4.1s-1.4 4.1-3.6 4.1-3.6-1.8-3.6-4.1 1.4-4.1 3.6-4.1Zm0 1.8c-1.1 0-1.7 1-1.7 2.3s.6 2.3 1.7 2.3 1.7-1 1.7-2.3-.6-2.3-1.7-2.3Z"
      />
    </svg>
  );
}
