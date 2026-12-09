import { describe, expect, it } from "vitest";

import { buildShareContacts } from "../contacts";

describe("buildShareContacts", () => {
  it("normalises both stored keyContacts shapes", () => {
    const bare = buildShareContacts([
      {
        id: "c1",
        firstName: "Dana",
        lastName: "Reyes",
        role: "HR Generalist",
        email: "dana@precision.example",
      },
    ]);
    expect(bare).toEqual([
      {
        id: "c1",
        name: "Dana Reyes",
        role: "HR Generalist",
        email: "dana@precision.example",
        isMain: true,
      },
    ]);

    const wrapped = buildShareContacts({
      contactCardLayoutStyle: "default",
      contacts: [
        {
          id: "c2",
          name: "Sam Cole",
          title: "Benefits Admin",
          email: "sam@precision.example",
        },
      ],
    });
    expect(wrapped).toHaveLength(1);
    expect(wrapped[0]).toMatchObject({
      name: "Sam Cole",
      role: "Benefits Admin",
      isMain: true,
    });
  });

  it("skips contacts without a usable email address", () => {
    const contacts = buildShareContacts([
      { id: "c1", name: "No Email", email: "" },
      { id: "c2", name: "Broken", email: "not-an-address" },
      { id: "c3", name: "Real", email: "real@precision.example" },
    ]);
    expect(contacts.map((contact) => contact.id)).toEqual(["c3"]);
  });

  it("de-duplicates the same inbox case-insensitively", () => {
    const contacts = buildShareContacts([
      { id: "c1", name: "First", email: "Dana@Precision.example" },
      { id: "c2", name: "Second", email: "dana@precision.example" },
    ]);
    expect(contacts).toHaveLength(1);
    expect(contacts[0].name).toBe("First");
  });

  it("flags the explicitly primary contact and lists it first", () => {
    const contacts = buildShareContacts([
      { id: "c1", name: "Advisor", email: "advisor@firm.example" },
      {
        id: "c2",
        name: "Plan Sponsor",
        email: "sponsor@precision.example",
        isPrimaryOverall: true,
      },
    ]);
    expect(contacts.find((contact) => contact.isMain)?.id).toBe("c2");
    expect(contacts.filter((contact) => contact.isMain)).toHaveLength(1);
    // The main contact leads the list even though it was stored second.
    expect(contacts[0].id).toBe("c2");
    expect(contacts[1].id).toBe("c1");
  });

  it("never lists the signed-in advisor's own contact", () => {
    const contacts = buildShareContacts(
      [
        { id: "self", name: "Advisor", email: "advisor@firm.example" },
        {
          id: "c2",
          name: "Plan Sponsor",
          email: "sponsor@precision.example",
        },
      ],
      {
        excludeEmails: [" ADVISOR@firm.example "],
        mainContact: { id: "self", email: "advisor@firm.example" },
      },
    );

    expect(contacts.map((contact) => contact.id)).toEqual(["c2"]);
    // The excluded row WAS the portal's main card, so nobody else is badged.
    expect(contacts.some((contact) => contact.isMain)).toBe(false);
  });

  it("badges the portal's main contact when they are listed", () => {
    const contacts = buildShareContacts(
      [
        { id: "c1", name: "Sponsor", email: "sponsor@precision.example" },
        { id: "c2", name: "Second", email: "second@precision.example" },
      ],
      { mainContact: { id: "c1", email: "sponsor@precision.example" } },
    );
    expect(contacts[0].id).toBe("c1");
    expect(contacts[0].isMain).toBe(true);
    expect(contacts.filter((contact) => contact.isMain)).toHaveLength(1);
  });

  it("treats the first row as main when the caller passes portal order", () => {
    const contacts = buildShareContacts(
      [
        { id: "c1", name: "First", email: "first@precision.example" },
        {
          id: "c2",
          name: "Flagged",
          email: "flagged@precision.example",
          isPrimaryOverall: true,
        },
      ],
      { mainIsFirst: true },
    );
    // A stale flag on the second row must not outrank the portal's first card.
    expect(contacts.map((contact) => contact.id)).toEqual(["c1", "c2"]);
    expect(contacts.find((contact) => contact.isMain)?.id).toBe("c1");
  });

  it("prefers the job title over the seat role", () => {
    const contacts = buildShareContacts([
      {
        id: "c1",
        name: "Dana Reyes",
        title: "HR Director",
        role: "Collaborator",
        email: "dana@precision.example",
      },
    ]);
    expect(contacts[0].role).toBe("HR Director");
  });

  it("carries the headshot, falling back to the legacy team image", () => {
    const contacts = buildShareContacts([
      {
        id: "c1",
        name: "Dana Reyes",
        email: "dana@precision.example",
        headshot: "org/dana.jpg",
      },
      {
        id: "c2",
        name: "Support Line",
        email: "support@precision.example",
        teamImage: "org/team.jpg",
      },
      {
        id: "c3",
        name: "No Photo",
        email: "nophoto@precision.example",
      },
    ]);
    expect(contacts[0].headshot).toBe("org/dana.jpg");
    expect(contacts[1].headshot).toBe("org/team.jpg");
    expect(contacts[2].headshot).toBeUndefined();
  });

  it("falls back to the leading contact, where the wizard pins Main Contact", () => {
    const contacts = buildShareContacts([
      { name: "Main Contact", email: "main@precision.example" },
      { name: "Second", email: "second@precision.example" },
    ]);
    expect(contacts[0].isMain).toBe(true);
    expect(contacts[1].isMain).toBe(false);
  });

  it("names a contact by email when every name field is empty", () => {
    const contacts = buildShareContacts([
      { email: "anonymous@precision.example" },
    ]);
    expect(contacts[0].name).toBe("anonymous@precision.example");
  });

  it("returns an empty list for a missing or malformed blob", () => {
    expect(buildShareContacts(null)).toEqual([]);
    expect(buildShareContacts("nonsense")).toEqual([]);
    expect(buildShareContacts({ contacts: "nope" })).toEqual([]);
  });
});
