import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ConfirmDialog } from "../confirm-dialog";

function renderDialog(props: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
  render(
    <ConfirmDialog
      open
      onOpenChange={vi.fn()}
      onConfirm={vi.fn()}
      title="Delete Document"
      description="Are you sure you want to delete this document?"
      {...props}
    />,
  );
  return screen.getByRole("alertdialog");
}

describe("ConfirmDialog width", () => {
  it("uses the snug max-w-sm width when size='sm'", () => {
    const dialog = renderDialog({ size: "sm" });
    expect(dialog.className).toContain("max-w-sm");
    expect(dialog.className).not.toContain("max-w-md");
    expect(dialog.className).not.toContain("max-w-lg");
  });

  it("defaults to max-w-md without children", () => {
    const dialog = renderDialog();
    expect(dialog.className).toContain("max-w-md");
    expect(dialog.className).not.toContain("max-w-sm");
  });

  it("widens to max-w-lg when extra children are supplied", () => {
    const dialog = renderDialog({
      children: <div data-testid="extra">extra</div>,
    });
    expect(dialog.className).toContain("max-w-lg");
    expect(dialog.className).not.toContain("max-w-md");
  });

  it("keeps the description full width and left aligned", () => {
    renderDialog();
    const desc = screen.getByText(
      "Are you sure you want to delete this document?",
    );
    expect(desc.className).toContain("col-span-2");
    expect(desc.className).toContain("text-left");
  });
});
