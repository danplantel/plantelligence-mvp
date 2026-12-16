import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FlyerBodyEditor, flyerBodyToHtml, htmlToFlyerBody } from "../flyer-body-editor";

/** Park a collapsed caret inside a text node (jsdom supports DOM ranges). */
function placeCaret(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

describe("flyer body editor", () => {
  it("renders markers as rich formatting", () => {
    expect(flyerBodyToHtml("Hello **bold** and _italic_")).toBe(
      "<div>Hello <strong>bold</strong> and <em>italic</em></div>",
    );
    expect(flyerBodyToHtml("- One\n- Two")).toBe(
      "<ul><li>One</li><li>Two</li></ul>",
    );
    expect(flyerBodyToHtml("{#ff0000}Red{/}")).toBe(
      '<div><span style="color:#ff0000">Red</span></div>',
    );
    // Theme-following accent runs carry a marker attribute, not a fixed hex.
    const accentHtml = flyerBodyToHtml("Hello {#accent}Red{/}", "#123456");
    expect(accentHtml).toContain('data-accent-text="true"');
    expect(accentHtml).toContain("color:#123456");
    // User markup is escaped, never executed.
    expect(flyerBodyToHtml("<b>x</b>")).toBe(
      "<div><b>x</b></div>",
    );
  });

  it("serializes editor HTML back to marker text", () => {
    expect(
      htmlToFlyerBody("<div>Hello <strong>bold</strong> and <em>italic</em></div>"),
    ).toBe("Hello **bold** and _italic_");
    // Inline elements at the editor root stay on the same line (Chrome emits
    // `Alpha <b>Beta</b>` after bolding a word of a fresh line).
    expect(htmlToFlyerBody("Alpha <b>Beta</b>")).toBe("Alpha **Beta**");
    expect(htmlToFlyerBody("Alpha <b><i>Beta</i></b>")).toBe("Alpha **_Beta_**");
    expect(htmlToFlyerBody("<ul><li>One</li><li>Two</li></ul>")).toBe(
      "- One\n- Two",
    );
    // A new line created inside a bullet item starts its own bullet — browsers
    // wrap that line in a div, and each inner line becomes a `- ` line.
    expect(
      htmlToFlyerBody("<ul><li>First<div>Second</div></li></ul>"),
    ).toBe("- First\n- Second");
    expect(
      htmlToFlyerBody("<ul><li>First<br>Second</li></ul>"),
    ).toBe("- First\n- Second");
    // An empty trailing item (Enter at the end of the list) adds no stray bullet.
    expect(htmlToFlyerBody("<ul><li>One</li><li><br></li></ul>")).toBe("- One");
    expect(
      htmlToFlyerBody("<div>Line one</div><div>Line two</div>"),
    ).toBe("Line one\nLine two");
    expect(
      htmlToFlyerBody('<div><span style="color:#ff0000">Red</span></div>'),
    ).toBe("{#ff0000}Red{/}");
    expect(
      htmlToFlyerBody(
        '<div>Hello <span data-accent-text="true" style="color:#123456">Red</span></div>',
      ),
    ).toBe("Hello {#accent}Red{/}");
  });

  it("ignores the editor's own inherited text colour when serializing", () => {
    // Chrome copies the editor's computed colour onto spans when it removes a
    // list. In dark mode that colour is white — it must never become a
    // `{#fafafa}` marker (the flyer would print white body text).
    expect(
      htmlToFlyerBody(
        '<div><span style="color: rgb(250, 250, 250)">White</span></div>',
        "rgb(250, 250, 250)",
      ),
    ).toBe("White");
    expect(
      htmlToFlyerBody(
        '<div><span style="color: #fafafa">White</span></div>',
        "rgb(250, 250, 250)",
      ),
    ).toBe("White");
    // A genuinely different colour still survives as a marker.
    expect(
      htmlToFlyerBody(
        '<div><span style="color: rgb(255, 203, 10)">Gold</span></div>',
        "rgb(250, 250, 250)",
      ),
    ).toBe("{#ffcb0a}Gold{/}");
  });

  it("shows formatted copy and emits marker text on input", () => {
    const onChange = vi.fn();
    const { container } = render(
      <FlyerBodyEditor value={"Hello **world**\n- First"} onChange={onChange} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;

    expect(editor.querySelector("strong")?.textContent).toBe("world");
    expect(editor.querySelector("li")?.textContent).toBe("First");
    expect(editor.textContent).not.toContain("**");

    editor.innerHTML = "<div>Hi <em>there</em></div>";
    fireEvent.input(editor);
    expect(onChange).toHaveBeenCalledWith("Hi _there_");
  });

  it("refuses an edit that exceeds the visible cap", () => {
    const onChange = vi.fn();
    const { container } = render(
      <FlyerBodyEditor value="Okay" onChange={onChange} maxLength={5} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;

    editor.innerHTML = "<div>Too long</div>";
    fireEvent.input(editor);

    expect(onChange).not.toHaveBeenCalled();
    expect(editor.textContent).toBe("Okay");
  });

  it("splits a bullet at the caret into a new bullet", () => {
    const onChange = vi.fn();
    const { container } = render(
      <FlyerBodyEditor value={"- One\n- Two"} onChange={onChange} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;
    const secondBullet = editor.querySelectorAll("li")[1].firstChild!;
    placeCaret(secondBullet, 1); // "T|wo"

    fireEvent.keyDown(editor, { key: "Enter" });

    expect(
      Array.from(editor.querySelectorAll("li")).map((li) => li.textContent),
    ).toEqual(["One", "T", "wo"]);
    expect(onChange).toHaveBeenLastCalledWith("- One\n- T\n- wo");
  });

  it("keeps the text in the first bullet when Enter is pressed with the bullet selected", () => {
    const onChange = vi.fn();
    const { container } = render(
      <FlyerBodyEditor value="- Hello world" onChange={onChange} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;
    const text = editor.querySelector("li")!.firstChild!;
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 11);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    fireEvent.keyDown(editor, { key: "Enter" });

    // A selected bullet splits at the selection's END: text stays in the
    // first bullet and a new empty bullet is created for the caret.
    expect(
      Array.from(editor.querySelectorAll("li")).map((li) => li.textContent),
    ).toEqual(["Hello world", ""]);
    expect(
      editor.querySelectorAll("li")[1].contains(selection.anchorNode),
    ).toBe(true);
  });

  it("adds a third bullet when Enter is pressed at the end of the second bullet", () => {
    const onChange = vi.fn();
    const { container } = render(
      <FlyerBodyEditor value={"- One\n- Two"} onChange={onChange} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;
    const secondBullet = editor.querySelectorAll("li")[1].firstChild!;
    placeCaret(secondBullet, 3); // end of the second bullet: "Two|"

    fireEvent.keyDown(editor, { key: "Enter" });

    const items = Array.from(editor.querySelectorAll("li"));
    expect(items).toHaveLength(3);
    // The caret lands in the new bullet so typing fills it.
    const selection = window.getSelection()!;
    expect(items[2].contains(selection.anchorNode)).toBe(true);

    items[2].textContent = "Three";
    fireEvent.input(editor);
    expect(onChange).toHaveBeenLastCalledWith("- One\n- Two\n- Three");
  });

  it("strips the computed colour Chrome adds when un-bulleting", () => {
    const onChange = vi.fn();
    const { container, getByRole } = render(
      <FlyerBodyEditor value={"- One\n- Two"} onChange={onChange} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;
    editor.style.color = "rgb(250, 250, 250)";
    const execCommand = vi.fn(() => {
      // What Chrome does on un-bulleting with the app's CSS loaded: wraps the
      // text in spans/strongs carrying the editor's own computed colour and
      // font-size (white in dark mode).
      editor.innerHTML =
        '<strong style="font-size: 0.875rem; color: rgb(250, 250, 250);">One</strong>' +
        '<span style="font-size: 0.875rem; color: rgb(250, 250, 250);"> tail</span><br>' +
        '<span style="font-size: 0.875rem; color: rgb(250, 250, 250);">Two</span>';
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    });
    const doc = document as unknown as { execCommand?: unknown };
    doc.execCommand = execCommand;
    try {
      const secondBullet = editor.querySelectorAll("li")[1].firstChild!;
      placeCaret(secondBullet, 1); // "T|wo"

      fireEvent.click(getByRole("button", { name: "Bullet point" }));

      expect(onChange).toHaveBeenLastCalledWith("**One** tail\nTwo");
      // The browser-copied inline styling is stripped from the editor DOM too.
      expect(editor.querySelector("[style]")).toBeNull();
    } finally {
      delete doc.execCommand;
    }
  });

  it("un-bullets from the toolbar instead of splitting the item again", () => {
    const onChange = vi.fn();
    const { container, getByRole } = render(
      <FlyerBodyEditor value={"- Alpha\n- Beta"} onChange={onChange} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;
    const execCommand = vi.fn(() => {
      // What Chrome does when the list is toggled off: plain lines again.
      editor.innerHTML = "<div>Alpha</div><div>Beta</div>";
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    });
    const doc = document as unknown as { execCommand?: unknown };
    doc.execCommand = execCommand;
    try {
      const secondBullet = editor.querySelectorAll("li")[1].firstChild!;
      placeCaret(secondBullet, 2); // "Be|ta"

      fireEvent.click(getByRole("button", { name: "Bullet point" }));

      // The button reaches the browser's list toggle — it never splits the
      // bullet at the caret into a brand-new bullet.
      expect(execCommand).toHaveBeenCalledWith("insertUnorderedList", false);
      expect(editor.querySelectorAll("li")).toHaveLength(0);
      expect(onChange).toHaveBeenLastCalledWith("Alpha\nBeta");
    } finally {
      delete doc.execCommand;
    }
  });

  it("splits a long bulletized paragraph without tripping the character limit", () => {
    const onChange = vi.fn();
    const body =
      "Explore your benefits, discover helpful resources, and access plan documents and important contacts whenever you need them.";
    const { container } = render(
      <FlyerBodyEditor value={`- ${body}`} onChange={onChange} maxLength={125} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;

    // Caret right before "discover" in the single bullet.
    const firstText = editor.querySelector("li")!.firstChild!;
    placeCaret(firstText, body.indexOf("discover"));
    fireEvent.keyDown(editor, { key: "Enter" });

    expect(editor.querySelectorAll("li")).toHaveLength(2);
    expect(onChange).toHaveBeenLastCalledWith(
      "- Explore your benefits,\n- discover helpful resources, and access plan documents and important contacts whenever you need them.",
    );

    // Caret right before "access" in the second bullet — bullet markers and
    // the line break it creates must not count against the 125-char cap.
    const secondText = editor.querySelectorAll("li")[1].firstChild!;
    placeCaret(secondText, (secondText.textContent ?? "").indexOf("access"));
    fireEvent.keyDown(editor, { key: "Enter" });

    expect(editor.querySelectorAll("li")).toHaveLength(3);
    expect(onChange).toHaveBeenLastCalledWith(
      "- Explore your benefits,\n- discover helpful resources, and\n- access plan documents and important contacts whenever you need them.",
    );
    // Typing at the start of the third bullet is accepted too (still ≤ 125).
    const thirdText = editor.querySelectorAll("li")[2].firstChild!;
    placeCaret(thirdText, 0);
    thirdText.textContent = `x${thirdText.textContent ?? ""}`;
    fireEvent.input(editor);
    expect(onChange).toHaveBeenLastCalledWith(
      "- Explore your benefits,\n- discover helpful resources, and\n- xaccess plan documents and important contacts whenever you need them.",
    );
  });

  it("runs the toolbar commands on the editor", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(
      <FlyerBodyEditor value="Hello world" onChange={onChange} />,
    );
    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;
    const execCommand = vi.fn(() => {
      editor.innerHTML = "<div>Hello <strong>world</strong></div>";
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    });
    const doc = document as unknown as { execCommand?: unknown };
    doc.execCommand = execCommand;
    try {
      await user.click(screen.getByRole("button", { name: "Bold" }));
      expect(execCommand).toHaveBeenCalledWith("bold", false);
      expect(onChange).toHaveBeenCalledWith("Hello **world**");
    } finally {
      delete doc.execCommand;
    }
  });

  it("applies and removes the theme accent on selected body text from the Color button", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onColorEnabledChange = vi.fn();
    function Harness() {
      const [value, setValue] = React.useState("Hello world");
      const [colorOn, setColorOn] = React.useState(false);
      return (
        <FlyerBodyEditor
          value={value}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
          accentColor="#123456"
          themeColor="#111111"
          colorEnabled={colorOn}
          showColor
          onColorEnabledChange={(next) => {
            onColorEnabledChange(next);
            setColorOn(next);
          }}
        />
      );
    }
    const { container } = render(<Harness />);

    const editor = container.querySelector('[role="textbox"]') as HTMLDivElement;
    editor.focus();
    const textNode =
      editor.querySelector("div")?.firstChild ?? editor.firstChild!;
    const start = (textNode.textContent ?? "").indexOf("world");
    const range = document.createRange();
    range.setStart(textNode, start);
    range.setEnd(textNode, start + "world".length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    await user.click(screen.getByRole("button", { name: "Color body text" }));

    expect(onChange).toHaveBeenCalledWith("Hello {#accent}world{/}");
    expect(onColorEnabledChange).toHaveBeenCalledWith(true);

    // Clicking Color again with the same text highlighted removes the accent
    // instead of duplicating the text.
    await user.click(screen.getByRole("button", { name: "Color body text" }));
    expect(onChange).toHaveBeenLastCalledWith("Hello world");
    expect(onColorEnabledChange).toHaveBeenLastCalledWith(false);
    expect(editor.textContent).toBe("Hello world");
  });
});
